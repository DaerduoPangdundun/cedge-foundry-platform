import type {fem} from "../../connector_runtime.js";

// Only numeric values from a validated, pinned study enter this fixed program.
function region(pad:fem.Pad) {
  return pad.box.map((v,i)=>(v+(i<3?-.015:.015)).toFixed(8)).join(", ");
}

export function meshProgram(c:fem.Conductor, h:number) {
  return `SetFactory("OpenCASCADE");
vol() = ShapeFromFile("bar.brep");
lo() = Surface In BoundingBox{${region(c.start)}};
hi() = Surface In BoundingBox{${region(c.end)}};
If (#lo() != 1 || #hi() != 1 || #vol() != 1)
  Error("Expected one conductor and a unique face at each end");
EndIf
Printf("Terminal surfaces %g %g on body %g",lo(0),hi(0),vol(0));
Physical Volume(1) = {vol()};
Physical Surface(11) = {lo()};
Physical Surface(12) = {hi()};
Mesh.MeshSizeMax = ${h};
Mesh.MeshSizeMin = ${h/4};
Mesh.MeshSizeFromCurvature = 16;
Mesh.MshFileVersion = 2.2;
Mesh.ElementOrder = 1;
Mesh.Optimize = 1;
`;
}

export const solverInput = `! Stationary DC comparison. Homogeneous material, ideal equipotential faces.
Header
  CHECK KEYWORDS Warn
  Mesh DB "." "mesh"
End
Simulation
  Max Output Level = 5
  Coordinate System = Cartesian 3D
  Simulation Type = Steady State
  Steady State Max Iterations = 1
  Output Intervals = 1
End
Body 1
  Target Bodies(1) = 1
  Equation = 1
  Material = 1
End
Material 1
  Name = "Reference conductor"
  Electric Conductivity = Real 5.8e7
End
Equation 1
  Active Solvers(2) = 1 2
End
Solver 1
  Equation = "Stat Current"
  Procedure = "StatCurrentSolve" "StatCurrentSolver"
  Variable = "Potential"
  Variable DOFs = 1
  Calculate Joule Heating = True
  Calculate Volume Current = True
  Linear System Solver = Iterative
  Linear System Iterative Method = CG
  Linear System Preconditioning = ILU1
  Linear System Max Iterations = 3000
  Linear System Convergence Tolerance = 1.0e-10
  Linear System Abort Not Converged = True
  Linear System Residual Output = 50
  Steady State Convergence Tolerance = 1.0e-9
End
Solver 2
  Equation = "Result Output"
  Procedure = "ResultOutputSolve" "ResultOutputSolver"
  Exec Solver = After Simulation
  Output File Name = "field"
  Vtu Format = True
  Binary Output = True
  Save Geometry Ids = True
End
Boundary Condition 1
  Target Boundaries(1) = 11
  Potential = Real 1.0e-3
End
Boundary Condition 2
  Target Boundaries(1) = 12
  Potential = Real 0.0
End
`;
