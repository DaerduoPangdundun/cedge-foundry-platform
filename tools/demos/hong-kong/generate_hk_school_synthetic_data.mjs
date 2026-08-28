import { createHash } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const outputRoot = resolve(process.cwd(), "apps/foundry-web/public/assets/demo-datasets/hk-school-operations");
const generatedAt = "2026-08-10T00:00:00.000Z";
const familyCount = 24;

const surnames = ["Chan", "Wong", "Lee", "Ho", "Lam", "Cheung", "Lau", "Ng", "Yeung", "Tang", "Leung", "Cheng"];
const parentNames = ["Annie", "Michael", "Carmen", "David", "Grace", "Henry", "Iris", "Jason", "Karen", "Leo", "Mandy", "Nicholas"];
const studentNames = ["Lucas", "Sophie", "Aiden", "Bella", "Chloe", "Daniel", "Emma", "Felix", "Hannah", "Isaac", "Jasmine", "Kai"];
const campuses = ["Hong Kong Island", "Kowloon", "New Territories"];
const yearGroups = ["Year 1", "Year 3", "Year 5", "Year 6", "Year 8", "Year 9", "Year 11"];
const stages = ["Enquiry", "Application review", "Assessment scheduled", "Offer review", "Transition planning"];
const languages = ["Traditional Chinese", "English", "English and Traditional Chinese"];
const homeLanguages = ["Cantonese", "English and Cantonese", "Mandarin and English", "English"];
const supportScenarios = [
  {
    strength: "Confident in everyday spoken English",
    need: "Needs more time for longer English reading passages",
    interest: "EAL reading and transition support",
    role: "EAL Lead",
    ealStatus: "review_requested"
  },
  {
    strength: "Interested in Design and Mathematics",
    need: "Transfer curriculum readiness confirmation",
    interest: "MYP subject transition planning",
    role: "MYP Coordinator",
    ealStatus: "not_requested"
  },
  {
    strength: "Strong collaborative learning and visual problem solving",
    need: "Parent requests confirmation of classroom transition supports",
    interest: "Class placement and transition planning",
    role: "Student Support Lead",
    ealStatus: "monitor"
  },
  {
    strength: "Enjoys science projects and bilingual presentations",
    need: "Family asks about academic English expectations",
    interest: "Academic language readiness review",
    role: "EAL Lead",
    ealStatus: "review_requested"
  }
];

const families = [];
const supportProfiles = [];
const communications = [];
const proposals = [];
const applications = [];
const applicationEvidenceItems = [];

for (let index = 0; index < familyCount; index += 1) {
  const number = index === 0 ? "1048" : index === 1 ? "2093" : String(3000 + index).padStart(4, "0");
  const studentNumber = index === 0 ? "8816" : index === 1 ? "9941" : String(7000 + index).padStart(4, "0");
  const surname = surnames[index % surnames.length];
  const parentName = `${parentNames[index % parentNames.length]} ${surname}`;
  const studentName = `${studentNames[index % studentNames.length]} ${surname}`;
  const familyId = `SYN-FAM-${number}`;
  const studentId = `SYN-STUDENT-${studentNumber}`;
  const parentId = `SYN-PARENT-${String(5000 + index).padStart(4, "0")}`;
  const applicationId = `SYN-OA-APP-${number}`;
  const email = `${parentNames[index % parentNames.length].toLowerCase()}.${surname.toLowerCase()}.${number}@example.test`;
  const mobile = `+852 5550 ${number}`;
  const scenario = supportScenarios[index % supportScenarios.length];
  const preferredLanguage = languages[index % languages.length];
  const homeLanguage = homeLanguages[index % homeLanguages.length];
  const occurredDay = String(1 + (index % 8)).padStart(2, "0");
  const revision = String(2 + (index % 4));

  families.push({
    familyId,
    openApplyFamilyId: `SYN-OA-FAM-${number}`,
    familyName: `${surname} family`,
    primaryParentId: parentId,
    primaryParentName: parentName,
    primaryEmail: email,
    primaryMobile: mobile,
    preferredLanguage,
    studentId,
    applicationId,
    studentName,
    yearGroup: yearGroups[index % yearGroups.length],
    campus: campuses[index % campuses.length],
    admissionsStage: stages[index % stages.length],
    profileCompletenessPct: 68 + ((index * 7) % 31),
    lastContactAt: `2026-08-${occurredDay}T${String(8 + (index % 9)).padStart(2, "0")}:12:00.000Z`,
    dataClass: "restricted",
    synthetic: true,
    sourceSystem: "openapply_synthetic_generator",
    sourceRecordVersion: revision
  });

  const applicationStatuses = ["submitted", "documents_pending", "assessment_invited", "decision_review", "offer_draft"];
  const curriculumInterests = ["IB PYP", "IB MYP", "British curriculum", "American curriculum", "Bilingual pathway"];
  const visaDeclarations = ["dependant_visa_declared_unverified", "student_visa_route_declared", "status_not_provided"];
  applications.push({
    applicationId,
    familyId,
    studentId,
    openApplyFamilyId: `SYN-OA-FAM-${number}`,
    academicYear: "2027-2028",
    intakeTerm: ["August", "January", "April"][index % 3],
    requestedYearGroup: yearGroups[index % yearGroups.length],
    curriculumInterest: curriculumInterests[index % curriculumInterests.length],
    applicationStatus: applicationStatuses[index % applicationStatuses.length],
    submittedAt: `2026-08-${occurredDay}T08:30:00.000Z`,
    applicationDeadlineType: index % 3 === 0 ? "rolling_school_confirmation_required" : "fixed_school_confirmation_required",
    documentCompletenessPct: 55 + ((index * 9) % 46),
    assessmentStatus: index % 5 >= 2 ? "staff_scheduling_or_review" : "not_scheduled",
    interviewStatus: index % 5 >= 3 ? "staff_review_pending" : "not_scheduled",
    visaRouteDeclared: visaDeclarations[index % visaDeclarations.length],
    visaReviewStatus: "human_evidence_review_required",
    feeDisclosureStatus: "official_fee_certificate_check_required",
    admissionsDecision: "not_made",
    decisionOwnerRole: "Admissions Director",
    humanReviewRequired: true,
    evidenceBoundary: "Synthetic application workflow only; no visa eligibility, school place, fee quote, assessment outcome or admission decision is inferred.",
    dataClass: "highly_restricted",
    synthetic: true,
    sourceSystem: "openapply_synthetic_generator",
    sourceRecordVersion: revision
  });

  for (const evidence of applicationEvidenceDefinitions(index)) {
    applicationEvidenceItems.push({
      evidenceItemId: `SYN-APP-EVID-${number}-${evidence.code}`,
      applicationId,
      familyId,
      studentId,
      evidenceType: evidence.type,
      label: evidence.label,
      required: true,
      status: evidence.status,
      humanVerified: false,
      reviewRole: evidence.reviewRole,
      sourceUri: `fixture://openapply/applications/${applicationId}/evidence/${evidence.code}`,
      evidenceBoundary: evidence.boundary,
      dataClass: evidence.dataClass,
      synthetic: true
    });
  }

  supportProfiles.push({
    supportProfileId: `SYN-SUPPORT-${studentNumber}`,
    familyId,
    studentId,
    studentName,
    homeLanguage,
    ealStatus: scenario.ealStatus,
    parentReportedStrengths: scenario.strength,
    parentReportedNeeds: scenario.need,
    supportInterest: scenario.interest,
    evidenceBoundary: "Synthetic parent-reported information; not a school assessment or diagnosis",
    humanReviewRole: scenario.role,
    reviewStatus: index % 5 === 0 ? "review_scheduled" : "pending",
    dataClass: "highly_restricted",
    synthetic: true,
    sourceSystem: "communication_extraction_synthetic_generator",
    retentionReviewDate: "2027-08-09"
  });

  const emailCommunicationId = `SYN-COMM-EMAIL-${String(index + 1).padStart(3, "0")}`;
  const followupCommunicationId = `SYN-COMM-${index % 2 === 0 ? "TEAMS" : "SERVICE"}-${String(index + 1).padStart(3, "0")}`;
  communications.push(
    {
      communicationId: emailCommunicationId,
      applicationId,
      channel: "email",
      occurredAt: `2026-08-${occurredDay}T09:12:00.000Z`,
      subject: `${studentName} admissions and language profile update`,
      senderIdentity: email,
      language: preferredLanguage,
      summary: `Synthetic parent message confirming ${homeLanguage} as the home language and requesting ${scenario.interest.toLowerCase()}.`,
      sentiment: index % 4 === 0 ? "concerned" : "neutral",
      familyId,
      studentId,
      identityMatchStatus: "matched",
      identityMatchConfidence: 0.99,
      identityMatchEvidence: "Exact synthetic parent email; student name and year context agree with the generated CRM profile",
      sourceSystem: "microsoft_graph_synthetic_generator",
      sourceMessageId: `SYN-GRAPH-MSG-${number}`,
      sourceUri: `fixture://microsoft-graph/messages/SYN-GRAPH-MSG-${number}`,
      collectionNoticeVersion: "PICS-DEMO-2026.1",
      dataClass: "restricted",
      synthetic: true
    },
    {
      communicationId: followupCommunicationId,
      applicationId,
      channel: index % 2 === 0 ? "teams_meeting_transcript" : "service_message",
      occurredAt: `2026-08-${occurredDay}T10:45:00.000Z`,
      subject: `${studentName} transition consultation`,
      senderIdentity: index % 2 === 0 ? "teams:synthetic-admissions-consultation" : mobile,
      language: index % 3 === 0 ? "English and Cantonese" : "English",
      summary: `Synthetic follow-up covering ${scenario.strength.toLowerCase()} and ${scenario.need.toLowerCase()}. Staff confirmation remains required.`,
      sentiment: "positive",
      familyId,
      studentId,
      identityMatchStatus: index % 6 === 0 ? "needs_review" : "matched",
      identityMatchConfidence: index % 6 === 0 ? 0.78 : 0.94,
      identityMatchEvidence: "Synthetic meeting or service identity agrees with the generated family profile; educational interpretation remains human-owned",
      sourceSystem: index % 2 === 0 ? "microsoft_graph_synthetic_generator" : "customer_service_synthetic_generator",
      sourceMessageId: `SYN-FOLLOWUP-${number}`,
      sourceUri: `fixture://communications/SYN-FOLLOWUP-${number}`,
      collectionNoticeVersion: "PICS-DEMO-2026.1",
      dataClass: "highly_restricted",
      synthetic: true
    }
  );

  const proposalBase = index * 3;
  proposals.push(
    proposal({
      id: proposalBase + 1,
      communicationId: emailCommunicationId,
      familyId,
      targetRecordType: "parent",
      targetRecordId: parentId,
      fieldName: "preferred_language",
      fieldLabel: "Parent preferred communication language",
      previousValue: "Not confirmed",
      proposedValue: preferredLanguage,
      evidenceText: "Synthetic parent email language and explicit preference statement.",
      confidence: 0.98,
      sensitivity: "normal",
      status: "pending_approval",
      revision,
      requestedAt: `2026-08-${occurredDay}T09:13:00.000Z`
    }),
    proposal({
      id: proposalBase + 2,
      communicationId: emailCommunicationId,
      familyId,
      targetRecordType: "student",
      targetRecordId: studentId,
      fieldName: "home_language",
      fieldLabel: "Student home language",
      previousValue: "Not recorded",
      proposedValue: homeLanguage,
      evidenceText: `Synthetic parent statement that ${studentName} uses ${homeLanguage} at home.`,
      confidence: 0.96,
      sensitivity: "sensitive",
      status: "pending_approval",
      revision,
      requestedAt: `2026-08-${occurredDay}T09:13:00.000Z`
    }),
    proposal({
      id: proposalBase + 3,
      communicationId: followupCommunicationId,
      familyId,
      targetRecordType: "student",
      targetRecordId: studentId,
      fieldName: "admissions_support_note",
      fieldLabel: "Admissions support note",
      previousValue: "No reviewed note",
      proposedValue: `${scenario.need}; ${scenario.role} review required. Synthetic parent report only.`,
      evidenceText: "Synthetic follow-up communication; no diagnosis or school assessment was inferred.",
      confidence: index % 6 === 0 ? 0.78 : 0.91,
      sensitivity: "sensitive",
      status: index % 6 === 0 ? "identity_review_required" : "pending_approval",
      revision,
      requestedAt: `2026-08-${occurredDay}T10:47:00.000Z`
    })
  );
}

await writeJson("families.json", families);
await writeJson("student-support-profiles.json", supportProfiles);
await writeJson("communications.json", communications);
await writeJson("crm-update-proposals.json", proposals);
await writeJson("international-school-applications.json", applications);
await writeJson("application-evidence-items.json", applicationEvidenceItems);

const fileContracts = [
  { fileName: "families.json", sourceId: "source-hk-school-ops-families", primaryKey: "familyId", recordType: "SchoolFamilyProfile" },
  { fileName: "student-support-profiles.json", sourceId: "source-hk-school-ops-student-support-profiles", primaryKey: "supportProfileId", recordType: "StudentSupportProfile" },
  { fileName: "communications.json", sourceId: "source-hk-school-ops-communications", primaryKey: "communicationId", recordType: "AdmissionsCommunication" },
  { fileName: "crm-update-proposals.json", sourceId: "source-hk-school-ops-crm-update-proposals", primaryKey: "proposalId", recordType: "CrmProfileUpdateProposal" },
  { fileName: "international-school-applications.json", sourceId: "source-hk-school-ops-international-school-applications", primaryKey: "applicationId", recordType: "InternationalSchoolApplication" },
  { fileName: "application-evidence-items.json", sourceId: "source-hk-school-ops-application-evidence-items", primaryKey: "evidenceItemId", recordType: "ApplicationEvidenceItem" },
  { fileName: "admissions-document-extractions.json", sourceId: "source-hk-school-ops-admissions-document-extractions", primaryKey: "extractionId", recordType: "AdmissionsDocumentExtraction" },
  { fileName: "complex-admissions-cases.json", sourceId: "source-hk-school-ops-complex-admissions-cases", primaryKey: "caseId", recordType: "ComplexAdmissionsCase" },
  { fileName: "complex-case-evidence.json", sourceId: "source-hk-school-ops-complex-case-evidence", primaryKey: "evidenceId", recordType: "ComplexCaseEvidence" },
  { fileName: "policy-documents.json", sourceId: "source-hk-school-ops-policy-documents", primaryKey: "policyId", recordType: "SchoolPolicyDocument" },
  { fileName: "policy-clauses.json", sourceId: "source-hk-school-ops-policy-clauses", primaryKey: "clauseId", recordType: "SchoolPolicyClause" }
];
const files = [];
for (const contract of fileContracts) {
  const { fileName, sourceId, primaryKey, recordType } = contract;
  const path = resolve(outputRoot, fileName);
  const content = await readFile(path);
  const records = JSON.parse(content.toString("utf8"));
  const fileStat = await stat(path);
  files.push({
    fileName,
    sourceId,
    primaryKey,
    recordType,
    records: records.length,
    bytes: fileStat.size,
    sha256: createHash("sha256").update(content).digest("hex")
  });
}

await writeJson("MANIFEST.json", {
  kind: "hk_school_operations_demo_source_manifest",
  version: "2026-08-10.3",
  projectId: "project-item-5d38fcb6",
  dataMode: "synthetic_demo",
  executionMode: "proposal_only",
  generatedAt,
  files,
  governance: {
    realPeople: false,
    realCrmWrites: false,
    syntheticPrefix: "SYN-",
    syntheticEmailDomain: "example.test",
    sourceEvidenceRequired: true,
    humanApprovalRequired: true
  }
});

console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_synthetic_data_generation",
  generatedAt,
  summary: {
    families: families.length,
    supportProfiles: supportProfiles.length,
    communications: communications.length,
    proposals: proposals.length,
    applications: applications.length,
    applicationEvidenceItems: applicationEvidenceItems.length,
    totalGeneratedRecords: families.length + supportProfiles.length + communications.length + proposals.length + applications.length + applicationEvidenceItems.length
  }
}, null, 2));

function proposal(values) {
  return {
    proposalId: `SYN-PROP-OA-${String(values.id).padStart(3, "0")}`,
    communicationId: values.communicationId,
    familyId: values.familyId,
    targetSystem: "OpenApply",
    targetRecordType: values.targetRecordType,
    targetRecordId: values.targetRecordId,
    fieldName: values.fieldName,
    fieldLabel: values.fieldLabel,
    previousValue: values.previousValue,
    proposedValue: values.proposedValue,
    evidenceText: values.evidenceText,
    confidence: values.confidence,
    sensitivity: values.sensitivity,
    status: values.status,
    approvalRequired: true,
    writebackEnabled: false,
    expectedRevision: values.revision,
    requestedAt: values.requestedAt,
    requestedBy: "communication-extraction-synthetic-agent",
    synthetic: true
  };
}

function applicationEvidenceDefinitions(index) {
  return [
    {
      code: "FORM",
      type: "application_form",
      label: "Application form",
      status: "received_unverified",
      reviewRole: "Admissions Officer",
      boundary: "Synthetic submitted form; identity and declarations remain unverified.",
      dataClass: "restricted"
    },
    {
      code: "REPORT",
      type: "prior_school_report",
      label: "Prior school report",
      status: index % 4 === 0 ? "missing" : "received_unverified",
      reviewRole: "Admissions Officer",
      boundary: "Synthetic document metadata only; academic interpretation remains staff-owned.",
      dataClass: "highly_restricted"
    },
    {
      code: "IDENTITY",
      type: "identity_guardianship",
      label: "Identity and guardianship evidence",
      status: "human_verification_required",
      reviewRole: "Admissions Compliance Officer",
      boundary: "Synthetic evidence placeholder; it does not establish identity or guardianship.",
      dataClass: "highly_restricted"
    },
    {
      code: "VISA",
      type: "residence_or_visa_information",
      label: "Residence or study visa information",
      status: "human_verification_required",
      reviewRole: "International Student Services",
      boundary: "Family-declared synthetic information only; no immigration eligibility determination.",
      dataClass: "highly_restricted"
    },
    {
      code: "SUPPORT",
      type: "language_and_support_profile",
      label: "Language and support profile",
      status: "parent_report_only",
      reviewRole: "EAL or Student Support Lead",
      boundary: "Synthetic parent report; not a diagnosis, placement decision or school assessment.",
      dataClass: "highly_restricted"
    }
  ];
}

async function writeJson(fileName, value) {
  await writeFile(resolve(outputRoot, fileName), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
