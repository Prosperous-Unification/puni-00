import {
  createAgentPool,
  listAgentPools,
  rekeyAgentPool,
  revokeAgentPool,
} from './agent-pool-shapes';
import {
  completeAuth0Link,
  completeOidcLogin,
  listAuthMethods,
  logoutOidcSession,
  refreshOidcSession,
  startAuth0Link,
  startOidcLogin,
} from './auth-oidc-shapes';
import {
  issueBearerContext,
  loginPassword,
  readPasswordSession,
  registerPassword,
} from './auth-password-shapes';
import { resetBrowserSession } from './auth-reset-shapes';
import { readBudgetHeadroom } from './budget-headroom-shapes';
import {
  createCalendarMarker,
  listCalendarMarkers,
  removeCalendarMarker,
  updateCalendarMarker,
} from './calendar-marker-shapes';
import { readCapacityMode, switchCapacityMode } from './capacity-mode-shapes';
import { readClaimHistory } from './claim-history-shapes';
import { renewClaimLeases } from './claim-lease-shapes';
import {
  listComputeProviders,
  putCapacityReport,
  registerComputeProvider,
  removeComputeProvider,
  updateComputeProvider,
} from './compute-provider-shapes';
import { getWorkItemDelivery } from './delivery-shapes';
import {
  listExternalSystems,
  listPeople,
  listServices,
  listTags,
  listTeams,
  listWorkItemTypes,
} from './directory-shapes';
import {
  createDomainChallenge,
  listOrganizationDomains,
  releaseDomainClaim,
  rotateDomainProof,
  verifyDomainClaim,
} from './domain-shapes';
import { gatewayDependencyAdmission } from './gateway-dependency-http-shapes';
import { grantRole, listGrants, revokeRole } from './grant-shapes';
import { readHistory } from './history-shapes';
import { importWorkPackage } from './import-shapes';
import { dependencyCapability, health, metrics } from './infrastructure-shapes';
import {
  forwardInternal,
  gatewayBrowserWorkPackageAccess,
  gatewayWorkPackageAccess,
  resumeInternal,
} from './internal-http-shapes';
import {
  acceptInvitation,
  createInvitation,
  listInvitations,
  revokeInvitation,
} from './invitation-shapes';
import { approveJoinRequest, denyJoinRequest, listJoinRequests } from './join-request-shapes';
import {
  createMachineCredential,
  listMachineCredentials,
  listTrustedIssuers,
  registerTrustedIssuer,
  removeTrustedIssuer,
  revokeMachineCredential,
  rotateMachineCredential,
} from './machine-credential-shapes';
import {
  endMcpConsentCredential,
  issueMcpDelegation,
  issueMcpMachineGrant,
  listMcpOrganizations,
  mintMcpConsentCredential,
  readMcpAuthority,
} from './mcp-delegation-shapes';
import { listMeasures } from './measure-shapes';
import {
  confirmEmailChallenge,
  createEmailChallenge,
  createOnboardingOrganization,
  readOnboarding,
  submitOnboardingJoinRequest,
} from './onboarding-shapes';
import { readOrganizationLimits } from './organization-limits-shapes';
import {
  patchOrganizationSettings,
  readOrganizationSettings,
} from './organization-settings-shapes';
import {
  listMembers,
  listOrganizationMemberships,
  readActiveOrganization,
  removeMember,
  selectActiveOrganization,
} from './organization-shapes';
import { readOrganizationLoad, readPersonLoad } from './person-load-shapes';
import { readPersonWork } from './person-work-shapes';
import {
  createProject,
  deleteProject,
  listProjects,
  moveWorkPackage,
  patchProjectSettings,
  readProject,
  readProjectSettings,
  renameProject,
} from './project-shapes';
import {
  issueProvisioningToken,
  listProvisioningTokens,
  revokeProvisioningToken,
  rotateProvisioningToken,
} from './provisioning-token-shapes';
import {
  admitResourceRuntimeUse,
  bindResourceAuthority,
  ingestResourceRuntimeEvent,
  readResourceAuthority,
  readResourceCleanupRequests,
} from './resource-runtime-shapes';
import {
  previewDirectoryCapacity,
  readResourceOccupancy,
  readWorkPackageResources,
} from './resource-shapes';
import {
  appendResourceUseEvent,
  listResourceUses,
  readResourceUseHistory,
  registerResourceUse,
} from './resource-use-shapes';
import { runtimeCommandShapes } from './runtime-command-shapes';
import {
  compareSavedPlans,
  deleteSavedPlan,
  listSavedPlans,
  readSavedPlan,
  renameSavedPlan,
  savePlan,
} from './saved-plan-shapes';
import { readSessionPolicy, setSessionPolicy } from './session-policy-shapes';
import { approveSharedPeopleRestore } from './shared-people-restore-shapes';
import { smokeEcho } from './smoke-shapes';
import { readSolution } from './solution-shapes';
import { patchSpaceSettings, readSpaceSettings } from './space-settings-shapes';
import {
  addSpacePerson,
  addSpaceProject,
  addSpaceTeam,
  createSpace,
  listSpaces,
  moveSpaceProject,
  previewSpaceDeletion,
  previewSpaceProjectRemoval,
  readSpace,
  readSpaceInProgress,
  readSpaceRollUps,
  removeSpace,
  removeSpacePerson,
  removeSpaceProject,
  removeSpaceTeam,
  renameSpace,
} from './space-shapes';
import {
  createSsoConnection,
  listSsoConnections,
  removeSsoConnection,
  updateSsoConnection,
} from './sso-connection-shapes';
import { readStartableWork } from './startable-shapes';
import {
  bindCatalogueStep,
  listStepCatalogue,
  patchStepDefinition,
  readProjectStepManifest,
  readProjectSteps,
  readProjectStepUsage,
  reorderCatalogueBindings,
  retireStepDefinition,
  unbindCatalogueStep,
} from './step-catalogue-shapes';
import { patchWorkPackageStepValues } from './step-shapes';
import { readTimezones } from './timezone-shapes';
import {
  applyDirectoryCommands,
  applyWorkPackageCommands,
  getStepReference,
  getWorkItem,
  getWorkItemRows,
  getWorkItems,
  previewWorkItemMove,
  previewWorkItemTypeChange,
  previewWorkItemTypeDeletion,
  redoWorkPackage,
  undoWorkPackage,
} from './work-item-shapes';
import {
  discoverAddressCandidates,
  discoverAddressWorkPackages,
  resolveAddressReference,
} from './work-package-address-shapes';
import { readWorkPackageClaims } from './work-package-claims-shapes';
import { moveWorkPackageRank, readWorkPackageRank } from './work-package-rank-shapes';
import {
  createWorkPackage,
  exportWorkPackage,
  listWorkPackages,
  patchWorkPackage,
  patchWorkPackageSettings,
  readWorkPackage,
  readWorkPackageSettings,
  recordWorkPackageOpen,
  retryWorkPackageOptimization,
} from './work-package-shapes';

/** Migrated HTTP declarations; legacy families join this table as their handlers migrate. */
const ordinaryHttpShapes = [
  gatewayDependencyAdmission,
  bindResourceAuthority,
  readResourceAuthority,
  admitResourceRuntimeUse,
  ingestResourceRuntimeEvent,
  readResourceCleanupRequests,
  registerResourceUse,
  listResourceUses,
  appendResourceUseEvent,
  readResourceUseHistory,
  health,
  metrics,
  // Proof: omitting this registration failed the mounted generated-client/OpenAPI capability test.
  dependencyCapability,
  registerPassword,
  loginPassword,
  readPasswordSession,
  resetBrowserSession,
  issueBearerContext,
  listAuthMethods,
  startOidcLogin,
  completeOidcLogin,
  startAuth0Link,
  completeAuth0Link,
  refreshOidcSession,
  logoutOidcSession,
  smokeEcho,
  patchWorkPackageStepValues,
  listStepCatalogue,
  bindCatalogueStep,
  patchStepDefinition,
  retireStepDefinition,
  unbindCatalogueStep,
  reorderCatalogueBindings,
  readProjectSteps,
  readProjectStepUsage,
  readProjectStepManifest,
  listMembers,
  removeMember,
  listGrants,
  grantRole,
  revokeRole,
  listOrganizationMemberships,
  selectActiveOrganization,
  readActiveOrganization,
  listOrganizationDomains,
  releaseDomainClaim,
  createDomainChallenge,
  verifyDomainClaim,
  listProvisioningTokens,
  issueProvisioningToken,
  rotateProvisioningToken,
  revokeProvisioningToken,
  listMachineCredentials,
  createMachineCredential,
  rotateMachineCredential,
  revokeMachineCredential,
  listAgentPools,
  createAgentPool,
  rekeyAgentPool,
  revokeAgentPool,
  listTrustedIssuers,
  registerTrustedIssuer,
  removeTrustedIssuer,
  listComputeProviders,
  registerComputeProvider,
  updateComputeProvider,
  removeComputeProvider,
  putCapacityReport,
  rotateDomainProof,
  readSessionPolicy,
  setSessionPolicy,
  readOrganizationLimits,
  readOrganizationSettings,
  patchOrganizationSettings,
  previewDirectoryCapacity,
  readResourceOccupancy,
  listSsoConnections,
  createSsoConnection,
  updateSsoConnection,
  removeSsoConnection,
  listInvitations,
  createInvitation,
  revokeInvitation,
  acceptInvitation,
  listJoinRequests,
  approveJoinRequest,
  denyJoinRequest,
  readOnboarding,
  createOnboardingOrganization,
  submitOnboardingJoinRequest,
  createEmailChallenge,
  confirmEmailChallenge,
  listTeams,
  listPeople,
  listTags,
  listServices,
  listWorkItemTypes,
  listExternalSystems,
  readTimezones,
  readOrganizationLoad,
  readPersonLoad,
  readWorkPackageRank,
  moveWorkPackageRank,
  readCapacityMode,
  switchCapacityMode,
  approveSharedPeopleRestore,
  readHistory,
  readSolution,
  readProjectSettings,
  patchProjectSettings,
  createProject,
  listProjects,
  readProject,
  renameProject,
  deleteProject,
  moveWorkPackage,
  createWorkPackage,
  listWorkPackages,
  recordWorkPackageOpen,
  exportWorkPackage,
  importWorkPackage,
  readWorkPackage,
  readWorkPackageSettings,
  patchWorkPackage,
  patchWorkPackageSettings,
  retryWorkPackageOptimization,
  getWorkItems,
  getWorkItemRows,
  getWorkItem,
  // Proof: removing this entry made the delivery client/OpenAPI contract test find no client operation.
  getWorkItemDelivery,
  getStepReference,
  readStartableWork,
  readBudgetHeadroom,
  readPersonWork,
  readWorkPackageClaims,
  readClaimHistory,
  renewClaimLeases,
  readWorkPackageResources,
  listMeasures,
  applyWorkPackageCommands,
  previewWorkItemMove,
  previewWorkItemTypeChange,
  previewWorkItemTypeDeletion,
  applyDirectoryCommands,
  undoWorkPackage,
  redoWorkPackage,
  listCalendarMarkers,
  createCalendarMarker,
  updateCalendarMarker,
  removeCalendarMarker,
  savePlan,
  listSavedPlans,
  compareSavedPlans,
  readSavedPlan,
  renameSavedPlan,
  deleteSavedPlan,
  listSpaces,
  createSpace,
  readSpace,
  readSpaceSettings,
  patchSpaceSettings,
  readSpaceRollUps,
  readSpaceInProgress,
  renameSpace,
  removeSpace,
  addSpaceProject,
  addSpacePerson,
  addSpaceTeam,
  removeSpaceProject,
  removeSpacePerson,
  removeSpaceTeam,
  moveSpaceProject,
  previewSpaceDeletion,
  previewSpaceProjectRemoval,
  forwardInternal,
  resumeInternal,
  gatewayWorkPackageAccess,
  gatewayBrowserWorkPackageAccess,
  listMcpOrganizations,
  mintMcpConsentCredential,
  endMcpConsentCredential,
  issueMcpDelegation,
  readMcpAuthority,
  discoverAddressWorkPackages,
  discoverAddressCandidates,
  resolveAddressReference,
  issueMcpMachineGrant,
] as const;

export const httpShapes: readonly [...typeof ordinaryHttpShapes, ...typeof runtimeCommandShapes] = [
  ...ordinaryHttpShapes,
  ...runtimeCommandShapes,
];
