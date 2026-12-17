// 微信虚拟支付回调。先查正式订单，未命中再查开发订单，按订单所在集合处理权益。
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database(), ENT_COL = 'entitlements'
const VP_COL = 'vp_orders', ENT_COL_DEV = 'entitlements_dev'
const VP_COL_DEV = 'vp_orders_dev'
exports.main = async (event) => {
  const { Event } = event || {}
  try {
    console.log('[payNotify]', Event, event && event.OutTradeNo,
      'env=' + (event && event.Env), event && event.OpenId)
    console.log('[payNotify] raw', JSON.stringify(event))
    if (Event === 'xpay_goods_deliver_notify') return await onDeliver(event)
    if (Event === 'xpay_refund_notify') return await onRefund(event)
    if (Event === 'xpay_subscribe_ios_refund_query_notify') return onIosRefundQuery()
    return ok0()
  } catch (e) {
    console.error('[payNotify] 处理异常', Event, e)
    return { ErrCode: -1, ErrMsg: (e && e.message) || 'error' }
  }
}
function ok0(extra) { return Object.assign({ ErrCode: 0, ErrMsg: 'success' }, extra || {}) }
async function _findOrder(outTradeNo) {
  let q = await db.collection(VP_COL).where({ outTradeNo }).limit(1).get()
  if (q.data.length) return { order: q.data[0], vpCol: VP_COL, entCol: ENT_COL }
  q = await db.collection(VP_COL_DEV).where({ outTradeNo }).limit(1).get()
  if (q.data.length) return { order: q.data[0], vpCol: VP_COL_DEV, entCol: ENT_COL_DEV }
  return null
}

// 回调可能重复到达，已发货订单直接应答成功。
async function onDeliver(event) {
  const hit = await _findOrder(event.OutTradeNo)
  if (!hit) {
    console.error('[payNotify] 订单不存在，放弃（重推也无法补发）', event.OutTradeNo)
    return ok0()
  }
  const { order, vpCol, entCol } = hit
  if (order.status === 'delivered') return ok0()
  if ((event.Env | 0) !== (order.env | 0)) {
    console.error('[payNotify] 环境不匹配，不发货', 'event.Env=' + event.Env, 'order.env=' + order.env, event.OutTradeNo)
    return ok0()
  }
  const membership = {
    type: order.skuType || 'lifetime', expireAt: null, sku: order.productId, pricePaid: order.pricePaid,
    paidAt: Date.now()
  }
  const entQ = await db.collection(entCol).where({ openid: order.openid }).limit(1).get()
  if (entQ.data.length) {
    const ent = entQ.data[0]
    await db.collection(entCol).doc(ent._id).set({
      data: {
        openid: ent.openid, credits: ent.credits || 0, dailyDate: ent.dailyDate || '',
        dailyEarned: ent.dailyEarned || 0, freeDate: ent.freeDate || '', freeUsed: ent.freeUsed || 0,
        membership, updatedAt: Date.now()
      }
    })
  } else {
    await db.collection(entCol).add({
      data: {
        openid: order.openid, credits: 0, dailyDate: '', dailyEarned: 0,
        freeDate: '', freeUsed: 0, membership, updatedAt: Date.now()
      }
    })
  }
  await db.collection(vpCol).doc(order._id).update({
    data: { status: 'delivered', payOpenid: event.OpenId || '', paidAt: Date.now(), deliveredAt: Date.now() }
  })
  console.log('[payNotify] 已发货', event.OutTradeNo, order.productId, '->', order.openid)
  return ok0()
}

// 仅退款成功且当前会员 SKU 与订单商品一致时回收权益。
async function onRefund(event) {
  const outTradeNo = event.MchOrderId || event.OutTradeNo
  if (!outTradeNo) {
    console.error('[payNotify] 退款通知缺单号，结构异常，放弃（raw 日志可查报文）', JSON.stringify(event))
    return ok0()
  }
  if ((event.RetCode | 0) !== 0) {
    console.error('[payNotify] 退款未成功，不回收权益', outTradeNo, 'RetCode=' + event.RetCode, event.RetMsg)
    return ok0()
  }
  const hit = await _findOrder(outTradeNo)
  if (!hit) {
    console.error('[payNotify] 退款订单不存在', outTradeNo)
    return ok0()
  }
  const { order, vpCol, entCol } = hit
  if (order.status === 'refunded') return ok0()
  const entQ = await db.collection(entCol).where({ openid: order.openid }).limit(1).get()
  if (entQ.data.length) {
    const ent = entQ.data[0], m = ent.membership
    if (m && m.sku === order.productId) {
      await db.collection(entCol).doc(ent._id).set({
        data: {
          openid: ent.openid, credits: ent.credits || 0, dailyDate: ent.dailyDate || '',
          dailyEarned: ent.dailyEarned || 0, freeDate: ent.freeDate || '', freeUsed: ent.freeUsed || 0,
          updatedAt: Date.now()
        }
      })
      console.log('[payNotify] 已回收会员', order.openid)
    }
  }
  await db.collection(vpCol).doc(order._id).update({ data: { status: 'refunded', refundAt: Date.now() } })
  console.log('[payNotify] 退款处理完成', outTradeNo)
  return ok0()
}

function onIosRefundQuery() {
  return ok0({
    IosRefundQueryResponse: {
      result_code: 1, result_info: '虚拟商品已到账', evidence: '永久会员为虚拟商品，支付成功后立即到账并持续提供云端备份服务，购买页已注明不支持退款'
    }
  })
}
