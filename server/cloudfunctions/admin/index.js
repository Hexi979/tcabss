const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { dispatch } = require('./lib/core');

exports.main = async (event) => {
  const c = cloud.getWXContext();
  // 线上必须设 ENV_NAME=prod，届时只认微信上下文里的 OPENID，不接受 CLI 测试身份。
  const harness = process.env.ENV_NAME !== 'prod';
  const openid = c.OPENID || (harness ? (event && event.__asOpenid) : '') || (harness ? 'cli-bootstrap' : '');
  const admins = (process.env.ADMIN_OPENIDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isAdmin = !!openid && (admins.indexOf(openid) !== -1 || (harness && openid === 'cli-bootstrap'));
  return dispatch('admin', event, {
    openid,
    isAdmin,
    db: cloud.database(),
    now: () => Date.now(),
    env: process.env.ENV_NAME || '',
  });
};
