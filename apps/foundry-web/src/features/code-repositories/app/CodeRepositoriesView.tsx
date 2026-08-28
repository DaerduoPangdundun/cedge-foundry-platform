import { lazy, Suspense } from "react";
import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";

const LazyCodeDeveloperHome = lazy(async () => {
  const module = await import("../home/CodeDeveloperHome");
  return { default: module.CodeDeveloperHome };
});

const LazyCodeRepositoryCreateDialog = lazy(async () => {
  const module = await import("../shared/dialogs/CodeRepositoryDialogs");
  return { default: module.CodeRepositoryCreateDialog };
});

const LazyCodeRepositoryWorkspaceView = lazy(async () => {
  const module = await import("../workspace/CodeRepositoryWorkspaceView");
  return { default: module.CodeRepositoryWorkspaceView };
});

export function CodeRepositoriesView({ controller }: { controller: CodeRepositoriesController }) {
  const {
    closeRepositoryCreateDialog,
    createRepoOpen,
    createRepositoryFromTemplate,
    creatingRepository,
    currentUserId,
    developerHomeOpen,
    developerHomeQuery,
    developerHomeView,
    handleCreateRepository,
    handleOpenRepositoryFromHome,
    i18n,
    loading,
    newRepoName,
    notice,
    projectContext,
    repositoryTemplates,
    selectedCardTemplates,
    selectedHomeCard,
    selectedTemplateId,
    setDeveloperHomeQuery,
    setDeveloperHomeView,
    setNewRepoName,
    setSelectedTemplateId,
    visibleHomeRepos,
    workspaceProposals
  } = controller.home;

  if (developerHomeOpen) {
    return (
      <Suspense fallback={<CodeRepositoryWorkspaceLoading label={i18n.t("status.loading")} />}>
        <LazyCodeDeveloperHome
          homeView={developerHomeView}
          projectContext={projectContext}
          loading={loading}
          notice={notice}
          query={developerHomeQuery}
          repos={visibleHomeRepos}
          proposals={workspaceProposals}
          repositoryTemplates={repositoryTemplates}
          creatingRepository={creatingRepository}
          currentUserId={currentUserId}
          i18n={i18n}
          onHomeViewChange={setDeveloperHomeView}
          onOpenRepository={(targetRepoId) => void handleOpenRepositoryFromHome(targetRepoId)}
          onCreateRepository={(card, template, name, openTarget) => createRepositoryFromTemplate(card, template, name, openTarget)}
          onQueryChange={setDeveloperHomeQuery}
        />
        {createRepoOpen && selectedHomeCard ? (
          <LazyCodeRepositoryCreateDialog
            card={selectedHomeCard}
            creating={creatingRepository}
            i18n={i18n}
            name={newRepoName}
            selectedTemplateId={selectedTemplateId}
            templates={selectedCardTemplates}
            onClose={closeRepositoryCreateDialog}
            onNameChange={setNewRepoName}
            onSubmit={handleCreateRepository}
            onTemplateChange={setSelectedTemplateId}
          />
        ) : null}
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<CodeRepositoryWorkspaceLoading label={i18n.t("status.loading")} />}>
      <LazyCodeRepositoryWorkspaceView controller={controller.workspace} />
    </Suspense>
  );
}

function CodeRepositoryWorkspaceLoading({ label }: { label: string }) {
  return (
    <div className="code-developer-home">
      <main className="code-developer-home__main">
        <span className="code-home-loading" role="status">{label}</span>
      </main>
    </div>
  );
}
