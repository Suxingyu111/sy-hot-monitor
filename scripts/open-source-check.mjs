import { spawnSync } from 'node:child_process';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
  });

  if (result.error) {
    throw result.error;
  }

  return result;
}

function fail(message, details) {
  console.error(`\n[open-source-check] ${message}`);
  if (details) console.error(details.trimEnd());
  process.exit(1);
}

function assertNoPersonalPath() {
  const result = run(
    'git',
    [
      'grep',
      '-n',
      '-I',
      '-e',
      '/Users/suxingyu',
      '--',
      'docs',
      'README.md',
      'agent-skills',
      'design-system',
      'src',
      'tests',
    ],
    { capture: true },
  );

  if (result.status === 0) {
    fail('发现本机绝对路径，请替换为 <repo-root> 或通用描述。', result.stdout);
  }

  if (result.status !== 1) {
    fail('执行个人路径检查失败。', result.stderr);
  }
}

function assertNoSensitiveCandidateFiles() {
  const result = run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    capture: true,
  });
  if (result.status !== 0) {
    fail('读取 Git 候选文件列表失败。', result.stderr);
  }

  const candidateFiles = result.stdout.split('\n').filter(Boolean);
  const blocked = candidateFiles.filter((file) => {
    if (file === '.env.example') return false;
    return (
      file === '.env' ||
      file.startsWith('.env.') ||
      file.startsWith('data/') ||
      file.startsWith('.gstack/') ||
      file.startsWith('.superpowers/') ||
      file.startsWith('node_modules/') ||
      file.startsWith('dist/') ||
      file.endsWith('/.DS_Store') ||
      file === '.DS_Store'
    );
  });

  if (blocked.length > 0) {
    fail('发现不应提交到开源仓库的候选文件。', blocked.join('\n'));
  }
}

function assertPackContents() {
  const result = run('npm', ['pack', '--dry-run', '--json'], { capture: true });
  if (result.status !== 0) {
    fail('npm pack dry-run 执行失败。', result.stderr || result.stdout);
  }

  let payload;
  try {
    payload = JSON.parse(result.stdout);
  } catch (error) {
    fail(`无法解析 npm pack 输出：${error instanceof Error ? error.message : String(error)}`, result.stdout);
  }

  const files = Array.isArray(payload?.[0]?.files) ? payload[0].files : [];
  const paths = files
    .map((file) => (typeof file?.path === 'string' ? file.path : undefined))
    .filter(Boolean);

  const blocked = paths.filter((path) => {
    if (path === '.env.example') return false;
    return (
      path === '.env' ||
      path.startsWith('.env.') ||
      path.startsWith('data/') ||
      path.startsWith('.gstack/') ||
      path.startsWith('.superpowers/') ||
      path.startsWith('node_modules/') ||
      path.endsWith('/.DS_Store') ||
      path === '.DS_Store' ||
      path.includes('/Users/suxingyu')
    );
  });

  if (blocked.length > 0) {
    fail('npm 包内容包含禁止公开的路径。', blocked.join('\n'));
  }
}

assertNoPersonalPath();
assertNoSensitiveCandidateFiles();
assertPackContents();
console.log('[open-source-check] 通过');
