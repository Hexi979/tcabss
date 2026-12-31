#!/usr/bin/env node
/**
 * 生成「游戏深度保护」CLI 所需的 RSA 密钥对。
 *
 * 产物（默认放在项目之外，绝不进仓库）：
 *   D:\RuanJian\Doc\微信密钥\codefortify\id_rsa.conf      —— CLI 用（[appid] + [private_key]）
 *   D:\RuanJian\Doc\微信密钥\codefortify\public_key.pem   —— 复制到 MP 后台「研发工具箱 → 密钥管理」
 *
 * 用法：node tools/code-fortify/init-key.mjs [--dir <目录>] [--force]
 */
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPID = 'wxe07c8a14610045e3';
const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const outDir = resolve(
  arg('dir', process.env.ABSS_CODE_FORTIFY_KEYDIR || 'D:\\RuanJian\\Doc\\微信密钥\\codefortify'),
);
const secretPath = join(outDir, 'id_rsa.conf');
const pubPath = join(outDir, 'public_key.pem');
const guidePath = join(outDir, '说明.txt');

if (existsSync(secretPath) && !flag('force')) {
  console.error(`[init-key] 已存在密钥配置：${secretPath}`);
  console.error('[init-key] 为避免覆盖正在使用的密钥，已停止。确需重新生成请显式加 --force（之后必须重新上传公钥）。');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

writeFileSync(secretPath, `[appid]\n${APPID}\n\n[private_key]\n${privateKey.trim()}\n`, { encoding: 'utf8', mode: 0o600 });
writeFileSync(pubPath, publicKey, 'utf8');
writeFileSync(
  guidePath,
  [
    '《逃出深渊》游戏深度保护（代码混淆/水印）密钥说明',
    '',
    `AppID：${APPID}`,
    `私钥配置（CLI 使用，严禁提交仓库、严禁放进小游戏项目目录）：${secretPath}`,
    `公钥（上传到微信公众平台用）：${pubPath}`,
    '',
    '下一步：',
    '1. 登录微信公众平台（mp.weixin.qq.com）→ 开发支持 → 研发工具箱 → 密钥管理。',
    '2. 新增密钥，把 public_key.pem 的全部内容（含 BEGIN/END PUBLIC KEY 行）粘贴进去并保存。',
    '3. 回到项目运行：node tools/code-fortify/fortify.mjs --src <未加固成品目录> --out <加固输出目录>',
    '',
    '注意：公钥在 MP 后台生效后，私钥配置不可丢失；重新生成密钥对需要重新上传公钥。',
    '',
  ].join('\r\n'),
  'utf8',
);

console.log('[init-key] 已生成 2048 位 RSA 密钥对：');
console.log(`  私钥配置（勿外传）：${secretPath}`);
console.log(`  待上传公钥        ：${pubPath}`);
console.log('  请到 MP 后台「开发支持 → 研发工具箱 → 密钥管理」添加上面的公钥，然后再运行 fortify.mjs。');
