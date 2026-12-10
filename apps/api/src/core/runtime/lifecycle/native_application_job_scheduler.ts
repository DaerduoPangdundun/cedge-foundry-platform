import type {ResolvedPlatformTenantScope} from "../../../platform/tenancy/platform_tenant_scope.js";
interface NativeApplicationBackgroundWorker {
  start(options:{tenants:readonly ResolvedPlatformTenantScope[];pollIntervalMs?:number}):void;
  stop():Promise<void>;
}

interface NativeApplicationJobSchedulerOptions {
  tenants:readonly ResolvedPlatformTenantScope[];
  enabled:boolean;
  intervalMs:number;
  maxJobsPerTick:number;
  workerId:string;
  ready():boolean;
  cad?:{runOnce(tenant:ResolvedPlatformTenantScope,workerId?:string):Promise<unknown|null>};
  media?:NativeApplicationBackgroundWorker;
  drawingDocuments?:NativeApplicationBackgroundWorker;
  onError?():void;
}
/** Runtime owns timers; native application owners retain queues, leases, dispatch and artifacts. */
export class NativeApplicationJobScheduler {
  private timer?:ReturnType<typeof setInterval>;
  private cadWake?:ReturnType<typeof setImmediate>;
  private active?:Promise<void>;
  private closing?:Promise<void>;
  private closed=false;
  private mediaStarted=false;
  private drawingsStarted=false;
  private cursor=0;
  private ticks=0;
  private processed=0;
  private failures=0;
  private readonly tenants:ResolvedPlatformTenantScope[];
  constructor(private readonly options:NativeApplicationJobSchedulerOptions) {
    if(!Number.isSafeInteger(options.intervalMs)||options.intervalMs<100||options.intervalMs>60_000
      ||!Number.isSafeInteger(options.maxJobsPerTick)||options.maxJobsPerTick<1||options.maxJobsPerTick>10
      ||!options.tenants.length||options.tenants.length>100||!options.workerId.trim()
      ||options.tenants.some(tenant=>!tenant.organizationId?.trim()||!tenant.spaceId?.trim()))throw Error("Invalid native application worker configuration");
    this.tenants=structuredClone([...options.tenants]);
  }
  start():void {
    if(this.timer||!this.options.enabled)return;
    if(this.closed)throw Error("The native application worker has been closed");
    this.timer=setInterval(()=>{void this.tick();},this.options.intervalMs);this.timer.unref();void this.tick();
  }
  stop():void {
    if(this.closed)return;
    this.closed=true;if(this.timer)clearInterval(this.timer);this.timer=undefined;
    if(this.cadWake)clearImmediate(this.cadWake);this.cadWake=undefined;
    // Media closes admission synchronously when stop is called, before awaiting in-flight work.
    // Its native stop must run in this stack, so no request can enter during the next microtask.
    const stopping=[this.options.media,this.options.drawingDocuments].filter((port):port is NativeApplicationBackgroundWorker=>Boolean(port))
      .map(port=>{try{return port.stop();}catch(error){return Promise.reject(error);}});
    this.closing=Promise.allSettled(stopping).then(results=>{
      const failures=results.filter((result):result is PromiseRejectedResult=>result.status==="rejected");
      if(failures.length){this.failed();throw new AggregateError(failures.map(result=>result.reason),"Native application workers failed to close");}
    });
    // stop() closes admission immediately; the canonical shutdown plan later
    // awaits close() and must observe any actual worker-close failure.
    void this.closing.catch(()=>undefined);
  }
  async close():Promise<void>{this.stop();await Promise.all([this.active,this.closing]);}
  accepting():boolean{return Boolean(this.timer)&&!this.closed&&this.options.ready();}
  /** A committed scene can wake an idle worker through the usual claim path. */
  wakeCad():void {
    if(!this.options.cad||this.active||this.cadWake||!this.accepting())return;
    this.cadWake=setImmediate(()=>{this.cadWake=undefined;void this.tick();});
    this.cadWake.unref();
  }
  tick():Promise<void> {
    if(this.active)return this.active;
    if(!this.accepting())return Promise.resolve();
    const current=this.run();this.active=current;
    void current.then(()=>{if(this.active===current)this.active=undefined;},()=>{if(this.active===current)this.active=undefined;});
    return current;
  }
  private failed():void{this.failures++;try{this.options.onError?.();}catch{/* Logging cannot change native task state. */}}
  private async run():Promise<void> {
    this.ticks++;
    try{
      if(this.options.media&&!this.mediaStarted){this.options.media.start({tenants:this.tenants,pollIntervalMs:this.options.intervalMs});this.mediaStarted=true;}
      if(this.options.drawingDocuments&&!this.drawingsStarted){this.options.drawingDocuments.start({tenants:this.tenants,pollIntervalMs:this.options.intervalMs});this.drawingsStarted=true;}
      for(let index=0;this.options.cad&&index<this.options.maxJobsPerTick&&this.accepting();index++){
        const tenant=this.tenants[this.cursor++%this.tenants.length]!;
        if(await this.options.cad.runOnce(tenant,this.options.workerId))this.processed++;
      }
    }catch{this.failed();}
  }
  status(){return {enabled:this.options.enabled,started:Boolean(this.timer),active:Boolean(this.active),closed:this.closed,
    intervalMs:this.options.intervalMs,maxJobsPerTick:this.options.maxJobsPerTick,tenants:this.tenants.length,
    cad:Boolean(this.options.cad),media: Boolean(this.options.media)&&this.mediaStarted&&!this.closed,
    drawingDocuments:Boolean(this.options.drawingDocuments)&&this.drawingsStarted&&!this.closed,ticks:this.ticks,processed:this.processed,failures:this.failures};}
}
