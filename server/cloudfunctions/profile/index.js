const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { dispatch } = require('./lib/core');

exports.main = async (event) => {
  const c = cloud.getWXContext();
  const harness = process.env.ENV_NAME !== 'prod';
  const openid = c.OPENID || (harness ? (event && event.__asOpenid) : '') || (harness ? 'cli-bootstrap' : '');
  return dispatch('profile', event, {
    openid,
    isAdmin: false,
    db: cloud.database(),
    now: () => Date.now(),
    env: process.env.ENV_NAME || '',
  });
};
