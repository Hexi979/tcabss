/**
 * 把 shared/core.js 复制进每个云函数的 lib/ 目录。
 * 云函数上传时只打包所在目录，共享代码必须物理落进去。
 * 改完 core.js 后先跑 node scripts/build-functions.js，再上传。
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'shared', 'core.js');
const fns = ['save', 'config', 'profile', 'rank', 'admin', 'log'];

if (!fs.existsSync(src)) {
  console.error('缺少 shared/core.js');
  process.exit(1);
}

const code = fs.readFileSync(src, 'utf8');

for (const name of fns) {
  const dir = path.join(root, 'cloudfunctions', name, 'lib');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'core.js'), code, 'utf8');
  console.log('copied ->', path.relative(root, path.join(dir, 'core.js')));
}

console.log('done:', fns.length, 'functions');
