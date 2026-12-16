/**
 * githubService.js
 *
 * Handles GitHub version control operations: Push with commit, Pull/Update framework version,
 * branches/tags listing, and repository configuration using Git CLI and GitHub REST API.
 */

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CONFIG_FILE = path.join(process.cwd(), 'data', 'github-config.json');

function getConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('[githubService] Error reading config:', err.message);
  }
  return {
    repoUrl: '',
    branch: 'main',
    token: '',
    authorName: 'Visa Automation User',
    authorEmail: 'dm443790@gmail.com'
  };
}

// Git refs are passed straight to the git binary, so they must not be able to turn into
// an option (`-f`) or a path traversal (`../`).
const SAFE_GIT_REF = /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/;

function assertSafeRef(value, label = 'ref') {
  const ref = String(value == null ? '' : value).trim();
  if (!ref || !SAFE_GIT_REF.test(ref) || ref.includes('..')) {
    throw new Error(`Invalid git ${label}: ${JSON.stringify(String(value))}`);
  }
  return ref;
}

function sanitizeRemoteUrl(rawUrl) {
  let clean = String(rawUrl == null ? '' : rawUrl).trim();
  if (!clean) return '';
  if (clean.startsWith('-')) {
    throw new Error('Invalid repository URL: cannot begin with a hyphen.');
  }
  if (/[\s\0\r\n]/.test(clean) || /^ext::/i.test(clean)) {
    throw new Error('Invalid repository URL: unsupported scheme or control characters.');
  }
  if (/^https:\/\//i.test(clean)) {
    let parsed;
    try {
      parsed = new URL(clean);
    } catch {
      throw new Error('Invalid repository URL.');
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      throw new Error('Invalid repository URL.');
    }
    // Strip embedded credentials so tokens never touch git config.
    parsed.username = '';
    parsed.password = '';
    clean = parsed.toString();
  } else if (!/^git@github\.com:[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(\.git)?$/.test(clean)) {
    throw new Error('Invalid repository URL: only https:// or git@github.com: remotes are supported.');
  }
  return clean;
}

function assertSafeGitConfigValue(value, label = 'config value') {
  const str = String(value == null ? '' : value).trim();
  if (!str) return '';
  if (str.startsWith('-') || /[\0\r\n]/.test(str)) {
    throw new Error(`Invalid git ${label}.`);
  }
  return str;
}

function saveConfig(newConfig) {
  const current = getConfig();
  const next = newConfig && typeof newConfig === 'object' ? { ...newConfig } : {};
  if (next.repoUrl !== undefined) {
    next.repoUrl = next.repoUrl ? sanitizeRemoteUrl(next.repoUrl) : '';
  }
  if (next.branch !== undefined && next.branch !== '') {
    next.branch = assertSafeRef(next.branch, 'branch');
  }
  if (next.authorName !== undefined) {
    next.authorName = assertSafeGitConfigValue(next.authorName, 'authorName');
  }
  if (next.authorEmail !== undefined) {
    next.authorEmail = assertSafeGitConfigValue(next.authorEmail, 'authorEmail');
  }
  const updated = { ...current, ...next };
  const dir = path.dirname(CONFIG_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

/**
 * Run git WITHOUT a shell. Arguments are passed as an argv array, so `|`, `>`, `&&`,
 * `$(...)` and newlines inside a commit message or URL are inert data rather than syntax.
 * (The previous implementation built a shell string and only blocklisted a few characters.)
 */
function sanitizeGitMessage(msg, token) {
  let text = String(msg || '');
  if (token) {
    text = text.split(token).join('***');
  }
  return text.replace(/(https?:\/\/)([^/\s@]+)@/gi, '$1***@');
}

function runGitArgs(args, options = {}) {
  if (!Array.isArray(args) || args.length === 0) {
    return Promise.reject(new Error('Empty git command rejected'));
  }
  const argv = args.map((a) => String(a));
  if (argv.some((a) => a.startsWith('--upload-pack') || a.startsWith('--exec') || a === '-c' || a === '--config')) {
    return Promise.reject(new Error('Unsafe git command rejected'));
  }
  const fullArgs = ['-c', 'safe.directory=*', ...argv];
  const env = options.env ? { ...process.env, ...options.env } : process.env;
  const redactToken = options.redactToken || '';
  return new Promise((resolve, reject) => {
    execFile('git', fullArgs, { cwd: process.cwd(), env, maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(sanitizeGitMessage(stderr || error.message, redactToken)));
      }
      resolve(stdout ? stdout.trim() : '');
    });
  });
}

async function runAuthenticatedGitArgs(args, token) {
  if (!token) {
    return runGitArgs(args, { env: { GIT_TERMINAL_PROMPT: '0' } });
  }
  const askpassFile = path.join(
    os.tmpdir(),
    `va-git-askpass-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.sh`
  );
  const script = '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "x-access-token" ;;\n  *) printf "%s\\n" "$VA_GIT_ASKPASS_TOKEN" ;;\nesac\n';
  fs.writeFileSync(askpassFile, script, { mode: 0o700 });
  try {
    return await runGitArgs(args, {
      env: {
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: askpassFile,
        VA_GIT_ASKPASS_TOKEN: String(token),
      },
      redactToken: String(token),
    });
  } finally {
    try { fs.rmSync(askpassFile, { force: true }); } catch (_) {}
  }
}

/**
 * Backwards-compatible string form: tokenises into argv (honouring single/double quotes)
 * and delegates to runGitArgs, so no shell ever parses the command.
 */
function runGit(command) {
  if (typeof command !== 'string' || !command.trim()) {
    return Promise.reject(new Error('Empty git command rejected'));
  }
  if (/[\0\r\n]/.test(command)) {
    return Promise.reject(new Error('Unsafe git command rejected'));
  }
  const tokens = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(command)) !== null) {
    if (match[1] !== undefined) {
      tokens.push(match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    } else if (match[2] !== undefined) {
      tokens.push(match[2]);
    } else {
      tokens.push(match[3]);
    }
  }
  if (tokens[0] !== 'git') {
    return Promise.reject(new Error('Only git commands are allowed'));
  }
  return runGitArgs(tokens.slice(1));
}

async function ensureGitRepo() {
  const gitDir = path.join(process.cwd(), '.git');
  if (!fs.existsSync(gitDir)) {
    try {
      await runGit('git init -b main');
    } catch (e) {
      try {
        await runGit('git init');
        await runGit('git branch -M main');
      } catch (err2) {
        // ignore
      }
    }
  }
  const config = getConfig();
  if (config.authorName && config.authorEmail) {
    try {
      const safeName = assertSafeGitConfigValue(config.authorName, 'authorName');
      const safeEmail = assertSafeGitConfigValue(config.authorEmail, 'authorEmail');
      if (safeName && safeEmail) {
        await runGitArgs(['config', 'user.name', safeName]);
        await runGitArgs(['config', 'user.email', safeEmail]);
      }
    } catch (e) {
      // ignore
    }
  }
}

async function getStatus() {
  const config = getConfig();
  try {
    await ensureGitRepo();
    let statusOutput = await runGit('git status --porcelain');
    let currentBranch = '';
    try {
      currentBranch = await runGit('git branch --show-current');
    } catch (e) {
      currentBranch = config.branch || 'main';
    }
    if (!currentBranch) currentBranch = config.branch || 'main';
    
    let commitLog = [];
    try {
      const logStr = await runGitArgs(['log', '-n', '10', '--format=%h|%an|%ar|%s']);
      if (logStr) {
        commitLog = logStr.split('\n').map(line => {
          const [hash, author, time, message] = line.split('|');
          return { hash, author, time, message };
        });
      }
    } catch (e) {
      // Ignore if no commits yet
    }

    const modifiedFiles = statusOutput ? statusOutput.split('\n').filter(Boolean) : [];

    let updateInfo = null;
    if (config.repoUrl) {
      try {
        updateInfo = await checkForUpdates();
      } catch (e) {
        // ignore
      }
    }

    return {
      success: true,
      configured: !!config.repoUrl,
      currentBranch,
      repoUrl: config.repoUrl,
      modifiedCount: modifiedFiles.length,
      modifiedFiles,
      commitLog,
      updateInfo
    };
  } catch (err) {
    return {
      success: false,
      configured: !!config.repoUrl,
      currentBranch: config.branch || 'main',
      repoUrl: config.repoUrl,
      modifiedCount: 0,
      modifiedFiles: [],
      commitLog: [],
      error: err.message
    };
  }
}

async function configureRemote() {
  const config = getConfig();
  if (!config.repoUrl) {
    throw new Error('Repository URL not configured.');
  }

  let remoteUrl = sanitizeRemoteUrl(config.repoUrl);
  if (!remoteUrl.endsWith('.git')) {
    remoteUrl += '.git';
  }
  remoteUrl = sanitizeRemoteUrl(remoteUrl);

  try {
    await runGit('git remote remove origin');
  } catch (e) {
    // Ignore if origin didn't exist
  }

  await runGitArgs(['remote', 'add', 'origin', remoteUrl]);
  if (config.authorName && config.authorEmail) {
    const safeName = assertSafeGitConfigValue(config.authorName, 'authorName');
    const safeEmail = assertSafeGitConfigValue(config.authorEmail, 'authorEmail');
    if (safeName && safeEmail) {
      await runGitArgs(['config', 'user.name', safeName]);
      await runGitArgs(['config', 'user.email', safeEmail]);
    }
  }
}

async function pushChanges(commitMessage, targetBranch) {
  if (!commitMessage || !commitMessage.trim()) {
    throw new Error('Commit message is required.');
  }
  const config = getConfig();
  await configureRemote();

  const finalBranch = assertSafeRef((targetBranch && targetBranch.trim()) ? targetBranch : (config.branch || 'main'), 'branch');

  // If targetBranch is provided and differs from current branch, checkout -B targetBranch
  let currentBranch = '';
  try {
    currentBranch = await runGit('git branch --show-current');
  } catch (e) {
    currentBranch = config.branch || 'main';
  }

  if (targetBranch && targetBranch.trim() && targetBranch.trim() !== currentBranch) {
    await runGitArgs(['checkout', '-B', finalBranch]);
  }

  // Stage changes
  await runGit('git add -A');

  // Check if anything to commit
  const status = await runGit('git status --porcelain');
  if (status) {
    // Passed as a single argv entry: quotes, `|`, `$(...)` are literal text.
    await runGitArgs(['commit', '-m', String(commitMessage)]);
  }

  try {
    await runAuthenticatedGitArgs(['push', '-u', 'origin', finalBranch], config.token);
  } catch (pushErr) {
    // If push is rejected due to workflow scope, auto-untrack .github and retry
    if (pushErr.message && pushErr.message.includes("without 'workflow' scope")) {
      console.log('[githubService] Token lacks workflow scope. Automatically untracking .github/workflows and retrying push...');
      try {
        await runGitArgs(['rm', '--cached', '-r', '.github/workflows']).catch(() => {});
        let gitignore = fs.existsSync('.gitignore') ? fs.readFileSync('.gitignore', 'utf8') : '';
        if (!gitignore.includes('.github/')) {
          gitignore += '\n.github/\n';
          fs.writeFileSync('.gitignore', gitignore, 'utf8');
          await runGit('git add .gitignore');
        }
        await runGitArgs(['commit', '--amend', '--no-edit']).catch(() => {});
        await runAuthenticatedGitArgs(['push', '-u', 'origin', finalBranch], config.token);
        return {
          ok: true,
          success: true,
          branch: finalBranch,
          warning: 'workflow_excluded',
          message: `Successfully pushed changes to branch '${finalBranch}'! (Workflow files were excluded because the token lacks the 'workflow' scope).`
        };
      } catch (retryErr) {
        throw new Error(retryErr.message);
      }
    }
    throw pushErr;
  }

  return { ok: true, success: true, branch: finalBranch, message: `Successfully pushed changes to branch '${finalBranch}' on GitHub!` };
}

async function parseGitHubRepoOwnerAndName(repoUrl) {
  // matches https://github.com/owner/repo.git or git@github.com:owner/repo.git
  const match = repoUrl.match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(\.git)?$/i);
  if (!match) {
    throw new Error('Invalid GitHub repository URL format.');
  }
  return { owner: match[1], repo: match[2] };
}

function buildAccessRequestUrl(owner, repo, username) {
  const user = username || 'user';
  const title = encodeURIComponent(`Request write access for ${user}`);
  const body = encodeURIComponent(
    `Hi, I need write access to contribute to this repository. Please add me as a collaborator. My GitHub username is ${user}.`
  );
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/new?title=${title}&body=${body}&labels=access-request`;
}

async function checkUserPermission() {
  const config = getConfig();
  if (!config.repoUrl) {
    throw new Error('Repository URL not configured.');
  }
  if (!config.token) {
    return {
      canPush: false,
      level: 'none',
      username: config.authorName || 'guest',
      hasToken: false,
      error: 'no_token',
      message: 'Personal Access Token required to check permissions.'
    };
  }
  const { owner, repo } = await parseGitHubRepoOwnerAndName(config.repoUrl);

  const headers = {
    'User-Agent': 'Visa-Automation-Framework',
    'Accept': 'application/vnd.github.v3+json',
    'Authorization': `token ${config.token}`
  };

  // 1. Fetch user info to get username
  let username = config.authorName || 'user';
  try {
    const userRes = await fetch('https://api.github.com/user', { headers });
    if (userRes.status === 401 || userRes.status === 403) {
      const err = new Error('invalid_token');
      err.code = 'invalid_token';
      throw err;
    }
    if (userRes.ok) {
      const userData = await userRes.json();
      if (userData && userData.login) {
        username = userData.login;
      }
    }
  } catch (e) {
    if (e.code === 'invalid_token') throw e;
    if (e.name === 'FetchError' || e.code === 'ENOTFOUND' || e.code === 'ECONNREFUSED') {
      const netErr = new Error('network');
      netErr.code = 'network';
      throw netErr;
    }
  }

  // 2. Fetch repo details to check permissions
  let repoRes;
  try {
    repoRes = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, { headers });
  } catch (e) {
    const netErr = new Error('network');
    netErr.code = 'network';
    throw netErr;
  }

  if (repoRes.status === 401 || repoRes.status === 403) {
    const err = new Error('invalid_token');
    err.code = 'invalid_token';
    throw err;
  }

  if (!repoRes.ok) {
    const errText = await repoRes.text();
    throw new Error(`GitHub repo query failed (${repoRes.status}): ${errText}`);
  }

  const repoData = await repoRes.json();
  const permissions = repoData.permissions || {};
  const canPush = Boolean(permissions.push || permissions.admin || permissions.maintain);

  let level = 'none';
  if (permissions.admin) {
    level = 'admin';
  } else if (permissions.maintain) {
    level = 'maintain';
  } else if (permissions.push) {
    level = 'push';
  } else if (permissions.pull) {
    level = 'pull';
  }

  return {
    canPush,
    level,
    username,
    owner,
    repo,
    permissions
  };
}

async function getRemoteVersions() {
  const config = getConfig();
  if (!config.repoUrl) {
    throw new Error('Repository URL not configured.');
  }

  const { owner, repo } = await parseGitHubRepoOwnerAndName(config.repoUrl);
  const headers = {
    'User-Agent': 'Visa-Automation-Framework',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (config.token) {
    headers['Authorization'] = `token ${config.token}`;
  }

  const ownerSeg = encodeURIComponent(owner);
  const repoSeg = encodeURIComponent(repo);

  // Fetch branches
  const branchesRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/branches`, { headers });
  if (!branchesRes.ok) {
    const errText = await branchesRes.text();
    throw new Error(`Failed to fetch branches from GitHub API: ${errText}`);
  }
  const branchesData = await branchesRes.json();
  const branches = branchesData.map(b => ({ name: b.name, type: 'branch' }));

  // Fetch tags
  const tagsRes = await fetch(`https://api.github.com/repos/${ownerSeg}/${repoSeg}/tags`, { headers });
  let tags = [];
  if (tagsRes.ok) {
    const tagsData = await tagsRes.json();
    tags = tagsData.map(t => ({ name: t.name, type: 'tag' }));
  }

  return {
    success: true,
    versions: [...branches, ...tags]
  };
}

async function pullVersion(versionName) {
  const targetRef = assertSafeRef(versionName || 'main', 'ref');
  const config = getConfig();
  await configureRemote();

  // Check if targetRef is a tag
  let isTag = false;
  try {
    const { versions } = await getRemoteVersions();
    isTag = versions.some(v => v.type === 'tag' && v.name === targetRef);
  } catch (e) {
    // ignore
  }

  if (isTag) {
    await runAuthenticatedGitArgs(['fetch', 'origin', '--tags', '--prune'], config.token);
    await runGitArgs(['checkout', targetRef]);
    return {
      ok: true,
      success: true,
      detached: true,
      ref: targetRef,
      message: `Checked out tag '${targetRef}' in detached HEAD state.`
    };
  }

  // Otherwise, branch pull
  await runAuthenticatedGitArgs(['fetch', 'origin', '--prune'], config.token);
  try {
    await runGitArgs(['checkout', targetRef]);
  } catch (e) {
    await runGitArgs(['checkout', '-b', targetRef, `origin/${targetRef}`]);
  }
  await runAuthenticatedGitArgs(['pull', 'origin', targetRef], config.token);

  return { ok: true, success: true, detached: false, ref: targetRef, message: `Successfully updated framework to version '${targetRef}'!` };
}

async function getCommitDiff(sha) {
  const config = getConfig();
  if (!config.repoUrl) {
    throw new Error('Repository URL not configured.');
  }
  const { owner, repo } = await parseGitHubRepoOwnerAndName(config.repoUrl);
  const headers = {
    'User-Agent': 'Visa-Automation-Framework',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (config.token) {
    headers['Authorization'] = `token ${config.token}`;
  }

  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}`, { headers });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub API commit query failed: ${errText}`);
  }
  const data = await res.json();
  const rawFiles = data.files || [];
  const files = rawFiles.map(f => ({
    filename: f.filename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    patch: f.patch ? f.patch.substring(0, 2000) : ''
  }));

  return {
    ok: true,
    sha: data.sha || sha,
    message: data.commit?.message || '',
    author: data.commit?.author?.name || data.author?.login || 'Unknown',
    date: data.commit?.author?.date || '',
    files
  };
}

async function rollbackToTag(tag) {
  if (!tag || !tag.trim()) {
    throw new Error('Tag name is required for rollback.');
  }
  const targetTag = assertSafeRef(tag.trim(), 'tag');
  const config = getConfig();
  if (!config.repoUrl) {
    throw new Error('Repository URL not configured.');
  }
  const { owner, repo } = await parseGitHubRepoOwnerAndName(config.repoUrl);
  const headers = {
    'User-Agent': 'Visa-Automation-Framework',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (config.token) {
    headers['Authorization'] = `token ${config.token}`;
  }

  // Validate tag exists via GitHub API
  const tagsRes = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tags`, { headers });
  if (!tagsRes.ok) {
    throw new Error('Failed to verify tags with remote repository.');
  }
  const tags = await tagsRes.json();
  const exists = Array.isArray(tags) && tags.some(t => t.name === targetTag);
  if (!exists) {
    throw new Error(`Tag '${targetTag}' not found in remote repository.`);
  }

  await configureRemote();
  await runAuthenticatedGitArgs(['fetch', 'origin', '--tags', '--prune'], config.token);
  await runGitArgs(['checkout', targetTag]);

  return {
    ok: true,
    success: true,
    detached: true,
    tag: targetTag,
    message: `Working tree is now at ${targetTag}. To resume development, run: git checkout -b recover-${targetTag}`
  };
}

async function checkForUpdates() {
  const config = getConfig();
  if (!config.repoUrl) {
    return { hasUpdate: false, reason: 'Repository URL not configured' };
  }
  try {
    const { owner, repo } = await parseGitHubRepoOwnerAndName(config.repoUrl);
    const branch = config.branch || 'main';
    const headers = {
      'User-Agent': 'Visa-Automation-Framework',
      'Accept': 'application/vnd.github.v3+json'
    };
    if (config.token) {
      headers['Authorization'] = `token ${config.token}`;
    }

    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(branch)}`, { headers });
    if (!res.ok) {
      return { hasUpdate: false, error: `GitHub API status ${res.status}` };
    }
    const data = await res.json();
    const remoteSha = data.sha;

    let localSha = '';
    try {
      localSha = await runGit('git rev-parse HEAD');
    } catch (e) {
      localSha = '';
    }

    const hasUpdate = Boolean(remoteSha && localSha && remoteSha !== localSha);
    return {
      hasUpdate,
      remoteCommit: {
        sha: remoteSha ? remoteSha.substring(0, 7) : '',
        message: data.commit?.message?.split('\n')[0] || '',
        author: data.commit?.author?.name || '',
        date: data.commit?.author?.date || ''
      },
      localCommit: {
        sha: localSha ? localSha.substring(0, 7) : 'none'
      },
      branch
    };
  } catch (err) {
    return { hasUpdate: false, error: err.message };
  }
}

module.exports = {
  getConfig,
  saveConfig,
  getStatus,
  pushChanges,
  getRemoteVersions,
  pullVersion,
  checkForUpdates,
  checkUserPermission,
  buildAccessRequestUrl,
  getCommitDiff,
  rollbackToTag,
  parseGitHubRepoOwnerAndName
};
