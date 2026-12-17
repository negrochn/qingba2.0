const TOKENS = {
  light: {
    bg: '#ededed', card: '#ffffff', card2: '#f7f7f7', cellActive: '#ececec',
    text: '#1a1a1a', text2: '#737373', text3: '#b2b2b2'
  },
  dark: {
    bg: '#111111', card: '#191919', card2: '#202020', cellActive: '#373737',
    text: 'rgba(255,255,255,.8)', text2: 'rgba(255,255,255,.5)', text3: 'rgba(255,255,255,.3)'
  }
}
const WEEK_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
function ellipsis(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}
function fillCenter(ctx, text, cx, cy, font, color) {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy)
  ctx.textAlign = 'left'
}

// 以 750 为设计宽度，画布按设备像素比缩放，最高三倍。
function compose(opts, cb) {
  const t = opts.dark ? TOKENS.dark : TOKENS.light
  const canvas = opts.canvas, legend = opts.legend || [], rows = Math.ceil(legend.length / 2)
  const W = 750, PAD_X = 32, CARD_PAD = 24
  const HEAD_ROW_H = 48, TAB_PAD = 20, SUB_H = 64
  const HEAD_H_DATE = 76, HEAD_GAP = 24, LEG_TOP = 8
  const ROW_H = 92, AVATAR = 40, innerW = W - PAD_X * 2 - CARD_PAD * 2
  const colW = (innerW - 32) / 2, isDate = !!opts.dayBlock
  let headH = 0
  if (isDate) headH = HEAD_H_DATE + HEAD_GAP
  else if (opts.title) headH = HEAD_ROW_H + (opts.subText ? SUB_H : 0) + HEAD_GAP
  const CHART_H = opts.chartH || 480, FRAME = 32
  const H = FRAME + 32 + headH + CHART_H + (rows ? LEG_TOP + rows * ROW_H : 0) + 32 + FRAME
  const k = (opts.windowWidth / W) * Math.min(opts.pixelRatio || 2, 3)
  canvas.width = Math.round(W * k)
  canvas.height = Math.round(H * k)
  const ctx = canvas.getContext('2d')
  ctx.scale(k, k)
  ctx.fillStyle = t.bg
  ctx.fillRect(0, 0, W, H)
  const cardTop = FRAME
  roundRect(ctx, PAD_X, cardTop, W - PAD_X * 2, H - FRAME * 2, 20)
  ctx.fillStyle = t.card
  ctx.fill()
  const contentX = PAD_X + CARD_PAD
  if (isDate) {
    const d = new Date(opts.dayBlock + 'T00:00:00')
    const headY = cardTop + 32 + HEAD_H_DATE / 2
    const day = String(d.getDate())
    ctx.textBaseline = 'alphabetic'
    ctx.font = '52px sans-serif'
    const numW = ctx.measureText(day).width
    ctx.fillStyle = t.text
    ctx.fillText(day, contentX, headY + 14)
    ctx.font = '500 20px sans-serif'
    ctx.fillStyle = t.text3
    ctx.fillText(WEEK_EN[d.getDay()], contentX + 2, headY + 42)
    const lx = contentX + Math.max(numW, 44) + 24
    ctx.strokeStyle = t.text3
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(lx, headY - 32)
    ctx.lineTo(lx, headY + 36)
    ctx.stroke()
    const tx = lx + 24
    ctx.font = '26px sans-serif'
    ctx.fillStyle = t.text2
    ctx.fillText('星期' + '日一二三四五六'[d.getDay()], tx, headY - 6)
    ctx.font = '30px sans-serif'
    ctx.fillStyle = t.text
    ctx.fillText(`${d.getFullYear()} 年 ${d.getMonth() + 1} 月`, tx, headY + 36)
  }
  if (opts.title) {
    const headRowY = cardTop + 32
    ctx.textBaseline = 'middle'
    ctx.font = '600 34px sans-serif'
    ctx.fillStyle = t.text
    ctx.fillText(opts.title, contentX, headRowY + HEAD_ROW_H / 2)
    if (opts.tabs) {
      const { items, active } = opts.tabs
      ctx.font = '24px sans-serif'
      const itemWs = items.map(s => ctx.measureText(s).width + TAB_PAD * 2)
      const shellW = itemWs.reduce((a, b) => a + b, 0) + 8
      const shellX = contentX + innerW - shellW
      roundRect(ctx, shellX, headRowY, shellW, HEAD_ROW_H, 10)
      ctx.fillStyle = t.cellActive
      ctx.fill()
      let cx2 = shellX + 4
      items.forEach((s, i) => {
        const w = itemWs[i]
        if (i === active) {
          roundRect(ctx, cx2, headRowY + 4, w, HEAD_ROW_H - 8, 8)
          ctx.fillStyle = t.card
          ctx.fill()
        }
        fillCenter(ctx, s, cx2 + w / 2, headRowY + HEAD_ROW_H / 2,
          i === active ? '500 24px sans-serif' : '24px sans-serif',
          i === active ? t.text : t.text2)
        cx2 += w
      })
    }
  }
  if (opts.subText) {
    fillCenter(ctx, opts.subText, W / 2, cardTop + 32 + HEAD_ROW_H + SUB_H / 2, '30px sans-serif', t.text)
  }
  const chartY = cardTop + 32 + headH, img = canvas.createImage()
  img.onload = () => {
    const s = Math.min(innerW / img.width, CHART_H / img.height)
    const w2 = img.width * s, h2 = img.height * s
    ctx.drawImage(img, contentX + (innerW - w2) / 2, chartY + (CHART_H - h2) / 2, w2, h2)
    const legY = chartY + CHART_H + LEG_TOP
    legend.forEach((it, i) => {
      const x0 = contentX + (i % 2) * (colW + 32), y0 = legY + Math.floor(i / 2) * ROW_H
      const avY = y0 + (ROW_H - AVATAR) / 2 - 10
      ctx.beginPath()
      ctx.arc(x0 + AVATAR / 2, avY + AVATAR / 2, AVATAR / 2, 0, Math.PI * 2)
      ctx.fillStyle = it.color
      ctx.fill()
      fillCenter(ctx, it.initial, x0 + AVATAR / 2, avY + AVATAR / 2 + 1, '600 22px sans-serif', '#ffffff')
      const nameX = x0 + AVATAR + 6
      ctx.font = '26px sans-serif'
      const valW = ctx.measureText(it.valText).width
      const nameMax = colW - AVATAR - 6 - valW - 8
      ctx.fillStyle = t.text
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(ellipsis(ctx, it.name, nameMax), nameX, y0 + 32)
      ctx.fillStyle = t.text2
      ctx.fillText(it.valText, x0 + colW - valW, y0 + 32)
      const barY = y0 + 46, barW = colW - AVATAR - 6 - 52 - 8
      roundRect(ctx, nameX, barY, barW, 12, 6)
      ctx.fillStyle = t.card2
      ctx.fill()
      if (it.pct > 0) {
        roundRect(ctx, nameX, barY, Math.max(12, barW * it.pct / 100), 12, 6)
        ctx.fillStyle = it.color
        ctx.fill()
      }
      ctx.fillStyle = t.text2
      ctx.font = '24px sans-serif'
      ctx.textAlign = 'right'
      ctx.fillText(it.pct + '%', x0 + colW, barY + 12)
      ctx.textAlign = 'left'
    })
    wx.canvasToTempFilePath({
      canvas,
      success: r => cb(r.tempFilePath, ''),
      fail: err => cb(null, (err && err.errMsg) || '导出失败')
    })
  }
  img.onerror = () => cb(null, '图表加载失败')
  img.src = opts.chartImg
}

function buildDailyPoster(opts, cb) { compose({ ...opts, chartH: 480 }, cb) }
function buildTrendPoster(opts, cb) { compose({ ...opts, chartH: 380, legend: [] }, cb) }
const SHEET_C = {
  bg: '#ededed', text: '#1a1a1a', text2: '#737373', text3: '#b2b2b2',
  cellActive: '#ececec', divider: '#e5e5e5', brand: '#07C160', white: '#ffffff', card: '#ffffff'
}

// 成绩单海报与详情页共用 weeklySheet 的矩阵、时长和装饰数据。
function buildWeeklySheet(opts, cb) {
  const s = opts.sheet, canvas = opts.canvas
  const img = canvas.createImage()
  img.onload = () => paintWeeklySheet(opts, cb, img)
  img.onerror = () => paintWeeklySheet(opts, cb, null)
  img.src = `/images/deco/${s.deco.fruit}.png`
}
function paintWeeklySheet(opts, cb, decoImg) {
  const s = opts.sheet, canvas = opts.canvas
  const W = 750, PAD = 52, CW = W - PAD * 2
  const NAME_W = 307, COL_W = (CW - NAME_W) / 7
  const TOP = 52, HEAD_H = 210, COL_H = 44
  const ROW_H = 64, GAP_MID = 44, SEC_H = 48
  const INV_H = 96, BOT = 192, N = s.rows.length
  const NM = N + 1
  const H = TOP + HEAD_H + COL_H + NM * ROW_H + GAP_MID + SEC_H + N * INV_H + INV_H + BOT
  const k = (opts.windowWidth / W) * Math.min(opts.pixelRatio || 2, 3)
  canvas.width = Math.round(W * k)
  canvas.height = Math.round(H * k)
  const ctx = canvas.getContext('2d')
  ctx.scale(k, k)
  ctx.fillStyle = SHEET_C.bg
  ctx.fillRect(0, 0, W, H)
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.06)'
  ctx.shadowBlur = 16
  ctx.shadowOffsetY = 4
  roundRect(ctx, 32, 24, W - 64, H - 48, 24)
  ctx.fillStyle = SHEET_C.card
  ctx.fill()
  ctx.restore()
  ctx.textBaseline = 'middle'
  ctx.font = '24px sans-serif'
  const bw = ctx.measureText('QingBa').width + 52
  const bh = 48, by = TOP
  roundRect(ctx, W / 2 - bw / 2, by, bw, bh, bh / 2)
  ctx.fillStyle = SHEET_C.brand
  ctx.fill()
  fillCenter(ctx, 'QingBa', W / 2, by + bh / 2 + 1, '24px sans-serif', SHEET_C.white)
  fillCenter(ctx, '一周成绩单', W / 2, TOP + 98, '700 52px sans-serif', SHEET_C.text)
  fillCenter(ctx, `${s.weekLabel}　${s.rangeLabel}`, W / 2, TOP + 163, '30px sans-serif', SHEET_C.text2)
  ctx.strokeStyle = SHEET_C.divider
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(PAD, TOP + HEAD_H)
  ctx.lineTo(W - PAD, TOP + HEAD_H)
  ctx.stroke()
  let y = TOP + HEAD_H + 16
  ctx.font = '26px sans-serif'
  ctx.fillStyle = SHEET_C.text3
  ctx.textAlign = 'center'
  s.cols.forEach((c, j) => { ctx.fillText(c.label, PAD + NAME_W + j * COL_W + COL_W / 2, y + COL_H / 2) })
  ctx.textAlign = 'left'
  y += COL_H
  s.rows.forEach(row => {
    const mid = y + ROW_H / 2
    ctx.beginPath()
    ctx.arc(PAD + 18, mid, 18, 0, Math.PI * 2)
    ctx.fillStyle = row.color
    ctx.fill()
    fillCenter(ctx, row.initial, PAD + 18, mid + 1, '600 20px sans-serif', SHEET_C.white)
    ctx.font = '26px sans-serif'
    ctx.fillStyle = SHEET_C.text
    ctx.fillText(ellipsis(ctx, row.name, NAME_W - 46), PAD + 46, mid)
    row.cells.forEach((c, j) => {
      const cx = PAD + NAME_W + j * COL_W + COL_W / 2
      roundRect(ctx, cx - 22, mid - 22, 44, 44, 4)
      ctx.fillStyle = c.done ? SHEET_C.brand : SHEET_C.cellActive
      ctx.fill()
      if (c.done) fillCenter(ctx, '✓', cx, mid + 1, '600 24px sans-serif', SHEET_C.white)
    })
    y += ROW_H
  })
  ctx.beginPath()
  ctx.arc(PAD + 18, y + ROW_H / 2, 18, 0, Math.PI * 2)
  ctx.fillStyle = SHEET_C.brand
  ctx.fill()
  fillCenter(ctx, '周', PAD + 18, y + ROW_H / 2 + 1, '600 20px sans-serif', SHEET_C.white)
  ctx.font = '26px sans-serif'
  ctx.fillStyle = SHEET_C.text
  ctx.fillText(ellipsis(ctx, '我的一周', NAME_W - 46), PAD + 46, y + ROW_H / 2)
  s.mine.cells.forEach((c, j) => {
    const cx = PAD + NAME_W + j * COL_W + COL_W / 2
    roundRect(ctx, cx - 22, y + ROW_H / 2 - 22, 44, 44, 4)
    ctx.fillStyle = c.done ? SHEET_C.brand : SHEET_C.cellActive
    ctx.fill()
    if (c.done) fillCenter(ctx, '✓', cx, y + ROW_H / 2 + 1, '600 24px sans-serif', SHEET_C.white)
  })
  y += ROW_H
  ctx.strokeStyle = SHEET_C.divider
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(PAD, y + 24)
  ctx.lineTo(W - PAD, y + 24)
  ctx.stroke()
  y += GAP_MID
  ctx.font = '28px sans-serif'
  ctx.fillStyle = SHEET_C.text3
  ctx.fillText('本周总投入', PAD, y + 20)
  y += SEC_H
  const segSpan = (CW - 72 - 26) / 19
  const drawSegs = (x0, y0, segs, onColor) => {
    segs.forEach((sg, i) => {
      roundRect(ctx, x0 + i * segSpan, y0, 26, 26, 2)
      ctx.globalAlpha = sg.dim ? 0.35 : 1
      ctx.fillStyle = sg.on ? onColor : SHEET_C.cellActive
      ctx.fill()
      ctx.globalAlpha = 1
    })
  }
  const drawMinutes = (xRight, yC, parts) => {
    ctx.font = '30px sans-serif'
    const vWs = parts.map(p => ctx.measureText(String(p.v)).width)
    ctx.font = '20px sans-serif'
    const uWs = parts.map(p => ctx.measureText(String(p.u)).width)
    let x = xRight - (vWs.reduce((a, b) => a + b, 0) + uWs.reduce((a, b) => a + b, 0))
    parts.forEach((p, i) => {
      ctx.font = '30px sans-serif'
      ctx.fillStyle = SHEET_C.text
      ctx.fillText(String(p.v), x, yC)
      x += vWs[i]
      ctx.font = '20px sans-serif'
      ctx.fillStyle = SHEET_C.text3
      ctx.fillText(String(p.u), x, yC)
      x += uWs[i]
    })
  }
  const drawInvestRow = r => {
    ctx.beginPath()
    ctx.arc(PAD + 30, y + 48, 30, 0, Math.PI * 2)
    ctx.fillStyle = r.color
    ctx.fill()
    fillCenter(ctx, r.initial, PAD + 30, y + 49, '600 26px sans-serif', SHEET_C.white)
    ctx.font = '28px sans-serif'
    ctx.fillStyle = SHEET_C.text
    ctx.fillText(ellipsis(ctx, r.name, CW - 72 - 180), PAD + 72, y + 36)
    drawMinutes(PAD + CW, y + 36, r.parts || [])
    drawSegs(PAD + 72, y + 56, r.segs, r.color)
    y += INV_H
  }
  s.rows.forEach(drawInvestRow)
  ctx.beginPath()
  ctx.arc(PAD + 30, y + 48, 30, 0, Math.PI * 2)
  ctx.fillStyle = SHEET_C.brand
  ctx.fill()
  fillCenter(ctx, '周', PAD + 30, y + 49, '600 26px sans-serif', SHEET_C.white)
  ctx.font = '600 28px sans-serif'
  ctx.fillStyle = SHEET_C.text
  ctx.fillText('本周总投入', PAD + 72, y + 36)
  drawMinutes(PAD + CW, y + 36, s.summary.parts || [])
  drawSegs(PAD + 72, y + 56, s.summary.segs, SHEET_C.brand)
  y += INV_H + BOT
  const D = 40
  const drawDeco = (x, y0, rot) => {
    if (!decoImg) return
    ctx.save()
    ctx.translate(x + D / 2, y0 + D / 2)
    ctx.rotate(rot * Math.PI / 180)
    if (s.deco.glow || s.deco.sglow) {
      ctx.shadowColor = s.deco.sglow ? 'rgba(245, 124, 132, 0.9)' : 'rgba(7, 193, 96, 0.9)'
      ctx.shadowBlur = 12
    }
    ctx.globalAlpha = 0.9
    ctx.drawImage(decoImg, -D / 2, -D / 2, D, D)
    ctx.restore()
  }
  const DECO_TOP = [[64, 56], [120, 96], [62, 134]]
  DECO_TOP.forEach(([x, ty], i) => {
    drawDeco(x, ty, s.deco.spins[i])
    drawDeco(W - x - D, ty, s.deco.spins[i + 3])
  })
  const DECO_FOOT = [[64, 26], [120, 62], [62, 98]]
  DECO_FOOT.forEach(([x, dy], i) => {
    drawDeco(x, H - BOT + dy, s.deco.spins[6 + i])
    drawDeco(W - x - D, H - BOT + dy, s.deco.spins[9 + i])
  })
  if (s.deco.name) {
    ctx.font = '24px sans-serif'
    ctx.textAlign = 'left'
    const segTxt = ' · ' + (s.deco.rarityName || '')
    const nameW = ctx.measureText(s.deco.name).width
    const startX = W / 2 - (nameW + ctx.measureText(segTxt).width) / 2
    ctx.fillStyle = SHEET_C.text2
    ctx.fillText(s.deco.name, startX, H - BOT + 82)
    ctx.fillStyle = s.deco.rarity === 'hidden' ? '#b8860b' : (s.deco.rarity === 'seasonal' ? '#e05a64' : (s.deco.rarity === 'rare' ? '#27ae60' : SHEET_C.text2))
    ctx.fillText(segTxt, startX + nameW, H - BOT + 82)
  }
  wx.canvasToTempFilePath({
    canvas,
    success: r => cb(r.tempFilePath, ''),
    fail: err => cb(null, (err && err.errMsg) || '导出失败')
  })
}

module.exports = { buildDailyPoster, buildTrendPoster, buildWeeklySheet }
