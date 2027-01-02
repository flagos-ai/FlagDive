export async function scopedClient(app, target) {
  const { data: install } = await app.octokit.request(
    "GET /repos/" + target.repo + "/installation",
  );
  if (
    install.repository_selection !== "selected" ||
    install.account.login !== "flagos-ai" ||
    !install.app_slug
  )
    throw Error("Unexpected installation");
  const { token } = await app.octokit.auth({
    type: "installation",
    installationId: install.id,
    repositoryIds: [target.id],
  });
  const gh = new app.octokit.constructor({ auth: token });
  const { data: scope } = await gh.request("GET /installation/repositories");
  if (
    scope.total_count !== 1 ||
    scope.repositories[0].id !== target.id ||
    scope.repositories[0].full_name !== target.repo
  )
    throw Error("Unexpected token scope");
  return { gh, install };
}
