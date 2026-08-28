export function singaporeMaritimeIndependentReviewerCredentials(environment = process.env) {
  const username = environment.PLATFORM_GOVERNANCE_REVIEWER_USERNAME?.trim();
  const password = environment.PLATFORM_GOVERNANCE_REVIEWER_PASSWORD;
  if (!username || !password) {
    throw new Error(
      "Independent review is required. Set PLATFORM_GOVERNANCE_REVIEWER_USERNAME and PLATFORM_GOVERNANCE_REVIEWER_PASSWORD to a real pre-provisioned reviewer; the deployer will not create or synthesize one."
    );
  }
  return { username, password };
}

export function assertSingaporeMaritimeIndependentReviewer({ initiator, reviewer }) {
  const initiatorUserId = String(initiator?.userId ?? "").trim();
  const reviewerUserId = String(reviewer?.userId ?? "").trim();
  if (!initiatorUserId || !reviewerUserId) {
    throw new Error("Governed maritime review requires verified initiator and reviewer identities.");
  }
  if (initiatorUserId === reviewerUserId) {
    throw new Error("Independent reviewer must be a different verified principal from the deployment initiator.");
  }
  return reviewer;
}

export function singaporeMaritimeSyntheticReviewerAccounts(users) {
  if (!Array.isArray(users)) throw new Error("Maritime identity audit requires the current user inventory.");
  const legacyPrefixes = [
    "sg_gotham_reviewer_",
    "sg_core_ontology_reviewer_",
    "sg_readiness_label_reviewer_"
  ];
  return users
    .filter((user) => legacyPrefixes.some((prefix) =>
      String(user?.username ?? "").startsWith(prefix)))
    .map((user) => ({ userId: user.userId, username: user.username }));
}
