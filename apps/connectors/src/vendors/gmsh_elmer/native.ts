import {spawn} from "node:child_process";
import {readFile, writeFile, mkdir, stat, access} from "node:fs/promises";
import {join, dirname, delimiter, isAbsolute} from "node:path";
import {fem} from "../../connector_runtime.js";
import {meshProgram,solverInput} from "./decks.js";

const hash=fem.hash;
const check:typeof fem.check=fem.check;
export type Measurement = {
  microOhm:number; watts:number; nodes:number; tetrahedra:number; fieldSha256:string;
  startMm2:number; endMm2:number;
};
export type NativeWorker = {
  probe():Promise<string>;
  solve(dir:string, bar:fem.Conductor, data:Buffer, h:number, signal:AbortSignal):Promise<Measurement>;
};

// Hold the slot until the OS has closed the child, including aborts and timeouts.
function command(binary:string, args:string[], cwd:string, env:NodeJS.ProcessEnv, signal?:AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<string>((resolve,reject)=>{
    const child=spawn(binary,args,{cwd,env,shell:false,windowsHide:true,stdio:["ignore","pipe","pipe"]});
    let log="", stopped=false;
    const stop=()=>{stopped=true; child.kill("SIGKILL");};
    const timer=setTimeout(stop,signal?180_000:12_000);
    signal?.addEventListener("abort",stop,{once:true});
    const record=(data:Buffer)=>{
      if(stopped)return;
      log+=data.toString();
      if(log.length>2_000_000)stop();
    };
    child.stdout.on("data",record);
    child.stderr.on("data",record);
    child.once("error",()=>{stopped=true;});
    child.once("close",code=>{
      clearTimeout(timer);
      signal?.removeEventListener("abort",stop);
      if(signal?.aborted)reject(signal.reason);
      else if(stopped||code!==0)reject(Error("Native FEM process failed or exceeded limits"));
      else resolve(log);
    });
  });
}

async function bounded(file:string,limit:number) {
  const {size}=await stat(file);
  check(size>0 && size<=limit,"Unexpected FEM output size");
  return readFile(file);
}

// Check the actual tagged triangles after ElmerGrid's mm-to-m conversion.
export async function checkMesh(dir:string,c:fem.Conductor) {
  const mesh=join(dir,"mesh");
  const [nodes,tetrahedra,faces]=(await bounded(join(mesh,"mesh.header"),4096)).toString().trim().split(/\s+/).map(Number);
  check([nodes,tetrahedra,faces].every(n=>Number.isSafeInteger(n)&&n>0) &&
    nodes<=500000 && tetrahedra<=3000000 && faces<=100000, "Invalid FEM mesh size");
  const points=new Float64Array(nodes*3);
  let index=0;
  for(const line of (await bounded(join(mesh,"mesh.nodes"),48<<20)).toString().trim().split(/\r?\n/)){
    const [id,,x,y,z]=line.trim().split(/\s+/).map(Number);
    check(id===++index && [x,y,z].every(Number.isFinite),"Invalid mesh node");
    points.set([x*1000,y*1000,z*1000],(id-1)*3);
  }
  check(index===nodes,"Missing mesh nodes");
  const area=[0,0];
  const rows=(await bounded(join(mesh,"mesh.boundary"),12<<20)).toString().trim().split(/\r?\n/);
  check(rows.length===faces,"Missing terminal triangles");
  for(const line of rows){
    const [,tag,,,type,...ids]=line.trim().split(/\s+/).map(Number);
    check((tag===11||tag===12)&&type===303&&ids.length===3,"Unexpected mesh boundary");
    const pad=tag===11?c.start:c.end;
    const [a,b,d]=ids.map(id=>{
      check(Number.isInteger(id)&&id>0&&id<=nodes,"Invalid triangle index");
      const v=points.subarray((id-1)*3,id*3);
      check(Math.abs(v[pad.axis]-pad.point[pad.axis])<1e-4 &&
        v.every((x,i)=>x>=pad.box[i]-.001 && x<=pad.box[i+3]+.001),"Wrong terminal plane");
      return v;
    });
    const [u,v,w]=b.map((x,i)=>x-a[i]), [x,y,z]=d.map((x,i)=>x-a[i]);
    area[tag-11]+=Math.hypot(v*z-w*y,w*x-u*z,u*y-v*x)/2;
  }
  check([c.start,c.end].every((p,i)=>Math.abs(area[i]/p.areaMm2-1)<.005),"Terminal area changed");
  return {nodes,tetrahedra,startMm2:area[0],endMm2:area[1]};
}

export function nativeWorker(settings:NodeJS.ProcessEnv, work:string):NativeWorker {
  const gmsh=settings.FEM_GMSH, python=settings.FEM_GMSH_PYTHON, home=settings.FEM_ELMER_HOME;
  check(gmsh&&home&&isAbsolute(gmsh)&&isAbsolute(home)&&(!python||isAbsolute(python)),"Set absolute FEM tool paths");
  const bin=join(home,"bin"), ext=process.platform==="win32"?".exe":"";
  const grid=join(bin,"ElmerGrid"+ext), solver=join(bin,"ElmerSolver"+ext);
  const lib=join(home,"share","elmersolver","lib");
  // Never pass connector credentials or environment overrides from requests to a child.
  const env:NodeJS.ProcessEnv={PATH:bin+delimiter+process.env.PATH,SystemRoot:process.env.SystemRoot,
    TEMP:process.env.TEMP,TMP:process.env.TMP,LC_ALL:"C",ELMER_HOME:home,ELMER_LIB:lib,
    OMP_NUM_THREADS:"1",OPENBLAS_NUM_THREADS:"1",LD_LIBRARY_PATH:join(home,"lib")};
  const gm=(args:string[],cwd:string,signal?:AbortSignal)=>python
    ? command(python,["-B","-s",gmsh,...args],cwd,{...env,PYTHONPATH:dirname(dirname(gmsh))},signal)
    : command(gmsh,args,cwd,env,signal);
  return {
    async probe(){
      await access(join(lib,process.platform==="win32"?"StatCurrentSolve.dll":"StatCurrentSolve.so"));
      const [m,g,s]=await Promise.all([gm(["-version"],work),command(grid,[],work,env),command(solver,["-v"],work,env)]);
      const v=m.trim().match(/^\d+\.\d+(\.\d+)?$/)?.[0], e=g.match(/Version:\s*([\d.]+)/)?.[1];
      check(v && e && s.includes("ELMER SOLVER (v "+e+")"),"Unavailable or mismatched FEM toolchain");
      return "Gmsh "+v+" / Elmer "+e;
    },
    async solve(dir,c,data,h,signal) {
      signal.throwIfAborted();
      await mkdir(dir);
      await writeFile(join(dir,"bar.brep"),data);
      await writeFile(join(dir,"case.sif"),solverInput);
      await writeFile(join(dir,"bar.geo"),meshProgram(c,h));
      const mesh=await gm(["bar.geo","-3","-o","bar.msh","-nt","2"],dir,signal);
      await writeFile(join(dir,"gmsh.log"),mesh);
      const tags=mesh.match(/Terminal surfaces (\d+) (\d+) on body/);
      check(tags && tags[1]!==tags[2] && !/^(Error|Warning)/m.test(mesh),"Gmsh quality or terminal check failed");
      const converted=await command(grid,["14","2","bar.msh","-out","mesh","-scale","0.001","0.001","0.001"],dir,env,signal);
      await writeFile(join(dir,"grid.log"),converted);
      check(converted.includes("a single piece") && converted.includes("Scaling mesh with vector [0.001 0.001 0.001]"),"Invalid mesh conversion");
      const geometry=await checkMesh(dir,c);
      const log=await command(solver,["case.sif"],dir,env,signal);
      await writeFile(join(dir,"elmer.log"),log);
      const field=await bounded(join(dir,"mesh","field_t0001.vtu"),160<<20);
      const header=field.subarray(0,2048).toString("latin1");
      check(header.includes('NumberOfPoints="'+geometry.nodes+'"') &&
        ['potential','volume current','joule heating'].every(n=>header.includes('Name="'+n+'"')),"Missing Elmer field");
      return {...geometry,...fem.solverOutput(log),fieldSha256:hash(field)};
    }
  };
}
