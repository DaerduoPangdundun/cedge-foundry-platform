export function platformRoleLabel(role: string): string {
  switch (role) {
    case "platform-admin": return "Platform administrator";
    case "operator": return "Platform operator";
    case "account-user": return "Account user";
    case "logic-author": return "Logic author";
    case "agent-author": return "Agent author";
    case "project-manager": return "Project manager";
    case "governed-task-worker": return "Governed task worker";
    case "simulation-fleet-sampler": return "Simulation fleet sampler";
    case "simulation-worker-runtime": return "Simulation worker runtime";
    default: return role;
  }
}

export function platformRoleDescription(role: string): string {
  switch (role) {
    case "platform-admin": return "Full platform administration role with all built-in permissions.";
    case "operator": return "Default role for new users. Can use the platform, run published logic and agents, and create projects.";
    case "account-user": return "Registered account that can create projects and access projects according to membership.";
    case "logic-author": return "Can run and manage AIP Logic workflows.";
    case "agent-author": return "Can run and manage platform agents.";
    case "project-manager": return "Can create projects and manage project membership and resources.";
    case "governed-task-worker": return "Can register and execute approval-bound external task leases with no administrative access.";
    case "simulation-fleet-sampler": return "Can coordinate the singleton Simulation worker fleet telemetry sampler with no administrative access.";
    case "simulation-worker-runtime": return "Can execute fenced Simulation worker jobs with no project administration access.";
    default: return "Custom role resolved by external policy.";
  }
}
