// What Azure DevOps's REST API answered for a public project, names, ids and
// commits replaced. The people and the links nothing reads are left out.

export const HEAD = '5b1f0c6e2d7a49388a6f0e1d2c3b4a5968778695'
export const MERGE = 'e07d1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b'
const PROJECT = '6ce954b1-ce1f-45d1-b94d-e6bf2464ba2c'
export const REPOSITORY = '2f1a0b9c-8d7e-4f6a-9b5c-1d2e3f4a5b6c'
const API = `https://dev.azure.com/acme/${PROJECT}/_apis`

/** One of `GET {project}/_apis/git/repositories/{repository}/pullrequests`. */
export const PULL = {
  repository: { id: REPOSITORY, name: 'web site', url: `${API}/git/repositories/${REPOSITORY}`, project: { id: PROJECT, name: 'Online Shop', state: 'unchanged', visibility: 'unchanged', lastUpdateTime: '0001-01-01T00:00:00' } },
  pullRequestId: 7,
  codeReviewId: 7,
  status: 'completed',
  creationDate: '2026-01-05T10:19:21.9666211Z',
  closedDate: '2026-01-05T10:30:06.6600087Z',
  title: 'Pay in three parts',
  sourceRefName: 'refs/heads/feature/pay',
  targetRefName: 'refs/heads/release/next',
  mergeStatus: 'succeeded',
  isDraft: false,
  mergeId: '9d3c1f5a-0b7e-4a86-8f21-6c5d4e3f2a1b',
  lastMergeSourceCommit: { commitId: HEAD, url: `${API}/git/repositories/${REPOSITORY}/commits/${HEAD}` },
  lastMergeCommit: { commitId: MERGE, url: `${API}/git/repositories/${REPOSITORY}/commits/${MERGE}` },
  url: `${API}/git/repositories/${REPOSITORY}/pullRequests/7`,
  supportsIterations: true,
}

/** One of `GET {project}/_apis/git/repositories/{repository}/refs?filter=heads/feature/pay`. */
export const REF = { name: 'refs/heads/feature/pay', objectId: HEAD, url: `${API}/git/repositories/${REPOSITORY}/refs?filter=heads%2Ffeature%2Fpay` }

/** One of `GET {project}/_apis/build/builds?branchName=refs/pull/7/merge`. */
export const PULL_BUILD = {
  _links: { self: { href: `${API}/build/Builds/1890` }, web: { href: `https://dev.azure.com/acme/${PROJECT}/_build/results?buildId=1890` } },
  properties: {},
  tags: [],
  validationResults: [],
  triggerInfo: { 'pr.number': '7', 'pr.isFork': 'False' },
  id: 1890,
  buildNumber: '20260105.3',
  status: 'completed',
  result: 'succeeded',
  queueTime: '2026-01-05T10:26:35.5981899Z',
  startTime: '2026-01-05T10:26:40.0465008Z',
  finishTime: '2026-01-05T10:30:04.7601379Z',
  url: `${API}/build/Builds/1890`,
  definition: { drafts: [], id: 155, name: 'Shop-PR validation', path: '\\', type: 'build', queueStatus: 'enabled', revision: 8 },
  sourceBranch: 'refs/pull/7/merge',
  sourceVersion: MERGE,
  priority: 'normal',
  reason: 'pullRequest',
  parameters: `{"system.pullRequest.pullRequestId":"7","system.pullRequest.sourceBranch":"refs/heads/feature/pay","system.pullRequest.targetBranch":"refs/heads/release/next","system.pullRequest.targetBranchName":"next","system.pullRequest.sourceCommitId":"${HEAD}","system.pullRequest.sourceRepositoryUri":"https://acme.visualstudio.com/Online%20Shop/_git/web%20site","system.pullRequest.pullRequestIteration":"2"}`,
  repository: { id: REPOSITORY, type: 'TfsGit', name: 'web site', clean: null, checkoutSubmodules: false },
  retainedByRelease: false,
  triggeredByBuild: null,
}

/** One of `GET {project}/_apis/build/builds?branchName=refs/heads/feature/pay`, which a push started. */
export const PUSH_BUILD = {
  ...PULL_BUILD,
  _links: { self: { href: `${API}/build/Builds/1892` }, web: { href: `https://dev.azure.com/acme/${PROJECT}/_build/results?buildId=1892` } },
  triggerInfo: { 'ci.sourceBranch': 'refs/heads/feature/pay', 'ci.sourceSha': HEAD, 'ci.message': 'Pay in three parts', 'ci.triggerRepository': REPOSITORY },
  id: 1892,
  definition: { ...PULL_BUILD.definition, id: 12, name: 'Shop-CI' },
  sourceBranch: 'refs/heads/feature/pay',
  sourceVersion: HEAD,
  reason: 'individualCI',
  parameters: undefined,
}
