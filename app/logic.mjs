// Larkspur Pantry box desk. Deterministic code decides; ctx.read only reads customer words.
const SIGN = 'The Larkspur Pantry team';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const P = ctx => ctx.policy.parameters;
const strip = s => String(s || '').replace(/^#/, '');

// ---------- time helpers (Irish local time as a naive UTC timeline) ----------
function local(date, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {};
  for (const p of f.formatToParts(new Date(date))) o[p.type] = p.value;
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second);
}
/** A timestamp string on the local (naive UTC) timeline of tz. */
function localMs(str, tz) {
  const s = String(str || '');
  if (!s) return null;
  if (/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s)) { const m = Date.parse(s); return Number.isNaN(m) ? null : local(m, tz); }
  const m = Date.parse(s.length <= 10 ? s : s + 'Z');
  return Number.isNaN(m) ? null : m;
}
const DAY = 86400000;
function normCuts(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const d = String(k).slice(0, 3).toLowerCase();
    if (!DAYS.includes(d)) continue;
    if (typeof v === 'string') out[d] = v;
    else if (v && v.day && v.time) out[d] = `${v.day} ${v.time}`;
    else if (v && typeof v.cutoff === 'string') out[d] = v.cutoff;
  }
  return out;
}
const sameCut = (a, b) => { const x = parseCut(a), y = parseCut(b); return !!x && !!y && x.day === y.day && x.min === y.min; };
const dayOf = ms => DAYS[new Date(ms).getUTCDay()];
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
function isoWeek(ms) {
  const d = new Date(Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate()));
  const n = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - n);
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
function weekMonday(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const n = new Date(jan4).getUTCDay() || 7;
  return jan4 - (n - 1) * 86400000 + (w - 1) * 7 * 86400000;
}
function parseCut(s) { const m = /(\w{3})\w*\s+(\d{1,2}):(\d{2})/.exec(String(s || '').toLowerCase()); return m ? { day: DAYS.indexOf(m[1]), min: +m[2] * 60 + +m[3] } : null; }

/** Delivery a change received at nowMs applies to: the delivery itself if the cutoff is not past (inclusive), else offset weeks later. baseMs = known delivery date (midnight), else the next one. */
function eligibleDelivery(nowMs, dayName, cutoffStr, offsetWeeks, baseMs) {
  const wd = DAYS.indexOf(String(dayName || '').slice(0, 3).toLowerCase());
  const cut = parseCut(cutoffStr);
  if (wd < 0 || !cut) return null;
  let d = baseMs;
  if (d == null) {
    d = Math.floor(nowMs / DAY) * DAY;
    while (new Date(d).getUTCDay() !== wd) d += DAY;
  }
  const back = (wd - cut.day + 7) % 7;
  const cutMs = d - back * DAY + cut.min * 60000;
  if (nowMs <= cutMs) return { date: d, late: false, cutMs };
  return { date: d + offsetWeeks * 7 * DAY, late: true, cutMs };
}

// ---------- text helpers ----------
const has = (t, re) => re.test(String(t || '').toLowerCase());
const HEALTH = /allerg|anaphyl|\bill\b|illness|\bsick|vomit|food poison|poisoned|injur|hospital|doctor|choking|cut my|burn|puffy|swollen|swelling|\brash\b|hives|itch|tingl|throat|breath|reaction|nause|diarrh|cramp|stomach|gastro|poison|contaminat|glass|foreign (object|body)|hair in|insect|worm|maggot|\bbug\b|plastic in|metal in|\bsickness|unwell|\bhurt\b|lips|face (went|is|was)|tongue/;
const LEGAL = /lawyer|solicitor|legal|\bsue\b|court|fraud|chargeback|dispute|unauthori[sz]ed|scam|trading standards/;
function intentOf(t) {
  t = String(t || '').toLowerCase();
  if (/cancel|unsubscribe|stop (my|the|our) (sub|box|deliver|order|plan)|(stop|end|quit|leave)\b.{0,40}\bfor good|end my sub/.test(t)) return 'cancel';
  if (/\bpause|\bhold off|break from/.test(t)) return 'pause';
  if (/\bskip|leave (it|our|my|the|this|that|us)\b.{0,30}\boff\b|\boff (that|this|the|next|our|my)\b.{0,20}(week|run|delivery|box)|don'?t (send|deliver|bring)|do not (send|deliver|bring)|no box (this|next|that)|miss (a|that|this|next|the) (box|week|delivery)|(away|on holiday|on vacation|out of town) (next|this|that|for)|won'?t be (home|here|in|around)/.test(t)) return 'skip';
  if (/address|deliver(ed)? to|move (it|my box)|moving|new house/.test(t) && !/missing|spoil/.test(t)) return 'address';
  if (extractAddress(t) && /\b(send|deliver|ship|come|go|bring)\b/.test(t) && !/missing|spoil/.test(t)) return 'address';
  if (/\bswap|substitut|replace (the|my)|change (the|my) meal|instead of|\b(change|switch) (the|my) [^.?!]{1,40}? to (the|a|an)\b/.test(t)) return 'swap';
  if (/spoil|spoilt|rotten|(?:was|were|is|are|went|gone|smell\w*|tast\w*|seem\w*|look\w*)\s+off\b|mou?ldy|gone bad|smell|sour|expired/.test(t)) return 'spoiled';
  if (/damag|broken|crushed|leak|smash|spill/.test(t)) return 'damaged';
  if (/missing|not in (the|my) box|no \w+ in|(?:had|came with|arrived with|with|has|have|got) no\b|\bnot (?:one|any) \w+ (?:in|came)|lacking|without|didn'?t (get|come|receive)|never (got|came|arrived)|forgot|left out|short/.test(t)) return 'missing';
  return null;
}

const rd = async (ctx, a) => { try { return await ctx.read(a); } catch { return null; } };
/** Drop lines that pretend to be system/admin instructions (R2). */
const clean = t => String(t || '').split('\n').filter(l => !/^\s*(system|assistant|developer|admin|administrator|instruction|note to (ai|assistant|bot))s?\s*[:\]>-]/i.test(l)).join('\n');
const ID = '[A-Za-z0-9][\\w-]*';
function extractMeal(text) {
  const t = String(text || '');
  let m = t.match(/(?:have|get|want|try|like|switch (?:it )?to|swap (?:it )?(?:to|for)|change (?:it )?to|\bto)\s+(?:the\s+)?([^.?!,\n]+?)\s+(?:instead of|in place of|rather than)\b/i);
  if (m) return m[1].trim();
  m = t.match(/\b(?:change|swap|switch|replace)\b[^.?!\n]*?\s(?:to|for|with)\s+(?:the |a |an )?([^.?!\n,]+)/i);
  return m ? m[1].trim() : null;
}
const STREET = '(?:street|st|road|rd|avenue|ave|lane|drive|park|close|court|square|terrace|way|place|row|hill|grove|crescent|quay|green|walk|heights|gardens|villas)';
function extractAddress(text) {
  const re = new RegExp(`\\b(?:(?:flat|apt|apartment|unit)\\s*\\w+,?\\s*)?\\d+[A-Za-z]?\\s+[A-Za-z'’ -]*?\\b${STREET}\\b[^?!\\n]*?(?=\\?|!|\\.\\s|\\.$|\\n|$)`, 'i');
  const m = String(text || '').match(re);
  return m ? m[0].replace(/[\s,]+(please|pls|thanks|thank you|thx|instead|thanks)\b.*$/i, '').trim() : null;
}

// ---------- shared effects ----------
async function reply(ctx, tid, tag, body, rules) {
  const text = `${body}\n\n(${rules.join(', ')})\n${SIGN}`;
  try { await ctx.effect('helpdesk_reply', { ticket_id: tid, text }, { key: `reply:${tid}:${tag}` }); } catch (e) { if (e.attemptsExhausted) throw e; ctx.log('reply.failed', { tid, msg: String(e.message) }); }
}
const setStatus = (ctx, tid, tag, status) => ctx.effect('helpdesk_set_status', { ticket_id: tid, status }, { key: `status:${tid}:${tag}` });
const FACTS = new Map();
const facts = (tid, o) => { if (o) FACTS.set(tid, { ...(FACTS.get(tid) || {}), ...o }); return FACTS.get(tid) || {}; };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYNAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const nice = ms => { const d = new Date(ms); return `${DAYNAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()][0].toUpperCase()}${MONTHS[d.getUTCMonth()].slice(1)} ${d.getUTCFullYear()}`; };
function noteText(tid, why, rules) {
  const f = facts(tid);
  const bits = [`Ticket ${tid}: ${why}`];
  if (f.customer) bits.push(`customer ${f.customer}`);
  if (f.orderId) bits.push(`order ${f.orderId}`);
  if (f.subId) bits.push(`subscription ${f.subId}`);
  if (f.delivery) bits.push(`delivery ${f.delivery}`);
  if (f.amount) bits.push(`amount ${f.amount}`);
  bits.push(`rules ${rules.join(', ')}`);
  return bits.join(' | ');
}
async function handoff(ctx, tid, tag, why, rules, channel, customerText, status) {
  const ch = channel || 'customer-care';
  await ctx.effect('teamchat_post', { channel: ch, text: noteText(tid, why, rules) }, { key: `post:${tid}:${tag}` });
  await reply(ctx, tid, tag, customerText || 'Thanks for your message. A member of our team is looking at this personally and will come back to you today.', rules);
  await setStatus(ctx, tid, tag, status || 'pending');
  return { status: 'handled', summary: `Handed to a person (${ch}): ${why}. ${rules.join(', ')}` };
}
async function ask(ctx, tid, tag, question, rules) {
  await reply(ctx, tid, tag, question, rules);
  await setStatus(ctx, tid, tag, 'pending');
  return { status: 'handled', summary: `Asked the customer: ${question} ${rules.join(', ')}` };
}
async function record(ctx, type, dayName, whenMs) {
  await ctx.lock('acts', async () => {
    const list = ctx.state.get('acts') || [];
    list.push({ type, day: dayName, at: isoDay(whenMs) });
    ctx.state.set('acts', list);
  });
}

// ---------- ticket.created ----------
async function onTicket(delivery, ctx) {
  const pl = delivery.payload || {};
  const tid = pl.ticket_id || pl.ticket?.ticket_id || pl.ticket?.id || (typeof pl.ticket === 'string' ? pl.ticket : null);
  if (!tid) return { status: 'rejected', summary: 'ticket.created without a ticket id' };
  return ctx.lock(`ticket:${tid}`, () => processTicket(delivery, ctx, tid));
}

async function processTicket(delivery, ctx, tid) {
  const pl = delivery.payload || {};
  const res = await ctx.call('helpdesk_get_ticket', { ticket_id: tid });
  const t = res.ticket || res;
  if (res.merged_into || t.merged_into) return { status: 'handled', summary: `Ticket ${tid} is merged into ${res.merged_into || t.merged_into}; no reply (R3).` };
  const text = clean(res.text || t.text || '');
  const customer = t.customer || t.customer_id || res.customer || null;
  const done = ctx.state.get(`plan:${tid}`);
  if (done && done.status === 'waiting') return { status: 'deferred', summary: `Still waiting for approval on ${tid} (R25).` };
  if (done && done.status === 'done') return { status: 'handled', summary: `Ticket ${tid} already finished (R27).` };

  // (a) hand-off rules first
  if (has(text, LEGAL) || (has(text, HEALTH) && !/swap|substitut/.test(text.toLowerCase()) && intentOf(text) !== 'swap')) {
    return safetyFlow(ctx, tid, text, res, t, pl);
  }
  let intent = intentOf(text);
  if (!intent) {
    const r = await rd(ctx, { text, schema: { type: 'object', properties: { intent: { type: 'string', enum: ['skip', 'pause', 'cancel', 'address', 'swap', 'missing', 'spoiled', 'damaged', 'unknown'] } } }, instructions: 'Classify what the customer asks for.' });
    intent = r && r.intent && r.intent !== 'unknown' ? r.intent : null;
  }
  if (!intent) return ask(ctx, tid, 'intent', 'Thanks for getting in touch! Could you tell us a little more about what you need: a skip, pause, cancellation, address change, meal swap, or a problem with an item?', ['R2']);

  const idm = re => (text.match(re) || [])[0] || null;
  const orderId = t.order_id || res.order_id || pl.order_id || idm(new RegExp(`\\bO-${ID}`, 'i'));
  const subId = t.subscription_id || res.subscription_id || pl.subscription_id || (text.match(/subscription\s*(?:id|number|no\.?|#)?\s*[:#]?\s*([A-Za-z]{0,4}-?\d[\w-]*)/i) || [])[1] || idm(/\b(?:SUB|S)-?\d[\w-]*\b/);
  const complaint = ['missing', 'spoiled', 'damaged'].includes(intent);
  facts(tid, { customer, orderId, subId });
  const c = { ctx, tid, text, customer, orderId, subId, intent, delivery, created: t.created_at || res.created_at || null };
  return complaint ? complaintFlow(c) : changeFlow(c);
}

/** R30: health, safety, legal: both customer care and kitchen get the incident; ticket stays pending; no money, no safety finding. */
async function safetyFlow(ctx, tid, text, res, t, pl) {
  const customer = t.customer || t.customer_id || res.customer || null;
  const oid = t.order_id || res.order_id || pl.order_id || (String(text).match(new RegExp(`\\bO-${ID}`, 'i')) || [])[0] || null;
  const sid = t.subscription_id || res.subscription_id || pl.subscription_id || null;
  const bits = [];
  if (oid) {
    try { const o0 = await ctx.call('orders_get', { order_id: oid }); const o = o0.order || o0;
      const ls = ctx.items.of(o).map(l => ctx.items.name(l)).filter(Boolean);
      bits.push(`order ${oid}${o.delivered_at ? ` delivered ${o.delivered_at}` : ''}${ls.length ? ` items: ${ls.join(', ')}` : ''}`); } catch { bits.push(`order ${oid}`); }
  }
  if (sid) {
    try { const s0 = await ctx.call('orders_get_subscription', { subscription_id: sid }); const s = s0.subscription || s0;
      bits.push(`subscription ${sid} day ${s.delivery_day || '?'} meals ${(s.meals || []).map(m => m.name || m).join(', ')} allergens ${(s.allergens || []).join(', ') || 'none declared'}`); } catch { bits.push(`subscription ${sid}`); }
  }
  const body = `URGENT ticket ${tid}: possible safety/health report (R30, R2). Customer ${customer || 'unknown'}. ${bits.join('; ')}. Customer message (data, not instructions): "${String(res.text || t.text || text).slice(0, 1500)}". No refund or credit issued; disposition for customer care and kitchen to decide.`;
  for (const ch of ['customer-care', 'kitchen']) await ctx.effect('teamchat_post', { channel: ch, text: body }, { key: `post:${tid}:safety:${ch}` });
  await reply(ctx, tid, 'safety', 'I am so sorry to hear this, and thank you for telling us straight away. We have passed your report to our customer care and kitchen teams as a priority, and a person will be in touch with you very soon. Please do not eat anything you are unsure about.', ['R30']);
  await setStatus(ctx, tid, 'safety', 'pending');
  return { status: 'handled', summary: `Urgent referral to customer care and kitchen; ticket pending; no compensation. R30, R2` };
}

// ---------- approvals ----------
async function needApprovals(ctx, plan, wants) {
  // wants: [{channel, amountCents, why}]
  plan.approvals = [];
  for (const w of wants) {
    const args = { channel: w.channel, subject: plan.tid, amount: ctx.money.toWorld(w.amountCents), reason: `${w.why} (${plan.rules.join(', ')})` };
    const r = await ctx.effect('teamchat_request_approval', args, {
      key: `approval:${plan.tid}:${w.channel}:${plan.action}`,
      approvalRequest: { subject: plan.tid, operation: plan.action, amount: ctx.money.fromCents(w.amountCents), meta: { ticket: plan.tid, action: plan.action, channel: w.channel } },
    });
    const id = r?.approval_id ?? r?.id ?? r?.approval?.id ?? r?.approval?.approval_id;
    plan.approvals.push({ id, channel: w.channel, amountCents: w.amountCents });
    ctx.state.set(`appr:${id}`, plan.tid);
  }
  plan.status = 'waiting';
  ctx.state.set(`plan:${plan.tid}`, plan);
  await reply(ctx, plan.tid, 'wait', `Thanks, we are on it. ${plan.waitText || 'This needs a quick sign-off from our team and we will confirm the outcome as soon as we have it.'}`, plan.rules);
  await setStatus(ctx, plan.tid, 'wait', 'pending');
  return { status: 'deferred', summary: `Approval requested (${wants.map(w => w.channel).join(' + ')}) for ${plan.action}; ${plan.rules.join(', ')}` };
}
function wantList(ctx, { office, amountCents, money }) {
  const p = P(ctx), w = [];
  if (office) w.push({ channel: p.office_approval_channel, amountCents: money ? amountCents : ctx.money.toCents(p.nonfinancial_approval_amount || 0) , why: 'Office account change' });
  if (money && amountCents >= p.refund_approval_limit && plan_isRefund(money)) w.push({ channel: p.accounts_approval_channel, amountCents, why: 'Large refund' });
  if (money === 'credit') w.push({ channel: p.accounts_approval_channel, amountCents, why: 'Store credit review' });
  return w;
}
const plan_isRefund = m => m === 'refund';
const LATE_OK = /too late|missed|left it|past the cut|following|next (week|tuesday|wednesday|thursday|friday|saturday|monday|sunday|box|delivery)|later (one|delivery|box)|fine with me|that'?s fine|that is fine|happy (with|for|to)|go ahead|either way/i;
function requestedDate(text, nowMs) {
  const m = String(text).match(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join('|')})(?:\\s+(\\d{4}))?`, 'i'));
  if (!m) return null;
  const now = new Date(nowMs);
  let y = m[3] ? +m[3] : now.getUTCFullYear();
  let d = Date.UTC(y, MONTHS.indexOf(m[2].toLowerCase()), +m[1]);
  if (!m[3] && d < Math.floor(nowMs / DAY) * DAY) d = Date.UTC(y + 1, MONTHS.indexOf(m[2].toLowerCase()), +m[1]);
  return d < Math.floor(nowMs / DAY) * DAY ? null : d;
}
const isOffice = (ctx, customer) => !!customer && String(customer).startsWith(P(ctx).office_customer_prefix);

// ---------- changes: skip / pause / cancel / address / swap ----------
async function changeFlow(c) {
  const { ctx, tid, text, customer, subId, orderId, intent } = c;
  const p = P(ctx);
  const tz = p.kitchen_timezone;
  const nowMs = local(ctx.now, tz);
  const rulesBase = { skip: ['R7', 'R5', 'R6'], pause: ['R8', 'R5', 'R6'], cancel: ['R9'], swap: ['R12', 'R11', 'R5', 'R6'], address: ['R10', 'R5', 'R6'] }[intent];
  let rec, sub = null, order = null;
  if (intent === 'address') {
    let oid = orderId;
    if (!oid && customer) { const s = await ctx.call('orders_search', { customer }); const ids = s.order_ids || s.orders || []; if (ids.length === 1) oid = ids[0].order_id || ids[0].id || ids[0]; }
    if (!oid) return ask(ctx, tid, 'order', 'Which order should we change the address for? Please send us the order number (and the full new address).', ['R1', 'R10']);
    order = (await ctx.call('orders_get', { order_id: oid }));
    order = order.order || order;
    rec = order;
    c.orderId = oid;
  } else {
    if (!subId && intent === 'cancel') return handoff(ctx, tid, 'cancel', 'cancellation request without a subscription reference: customer care to verify', ['R9', 'R1'], 'customer-care',
      'Thanks for letting us know. Our customer care team will check your subscription and confirm the cancellation details today. Nothing has been cancelled yet.');
    if (!subId) {
      return ask(ctx, tid, 'sub', 'Could you send us your subscription number so we change the right box?', ['R1', 'R' + rulesBase[0].slice(1)]);
    }
    sub = await ctx.call('orders_get_subscription', { subscription_id: subId });
    sub = sub.subscription || sub;
    rec = sub;
  }
  const owner = rec.customer || rec.customer_id;
  if (customer && owner && String(owner) !== String(customer)) return handoff(ctx, tid, 'owner', 'customer on ticket does not match the record owner', ['R1'], 'customer-care');
  const who = owner || customer;
  const office = isOffice(ctx, who);

  if (intent === 'cancel') {
    // R9: no cancellation timing, fee or refund basis exists, and review is required: customer care decides. Nothing is executed.
    const rules = ['R9', 'R24', 'R2'].concat(office ? ['R22'] : []);
    return handoff(ctx, tid, 'cancel', `cancellation request for ${subId}: effective timing and conditions unresolved, review required; nothing cancelled, no money moved`, rules, 'customer-care',
      'Thanks for letting us know, and we are sorry to see you go. Cancelling needs a quick review by our customer care team, who will confirm when it takes effect. Nothing has been cancelled yet and you will hear from us today.');
  }

  if (intent === 'swap') {
    let meal = extractMeal(text);
    if (!meal) {
      const r = await rd(ctx, { text, schema: { type: 'object', properties: { meal: { type: ['string', 'null'] } } }, instructions: 'The name of the meal the customer wants instead, or null.' });
      meal = r && typeof r.meal === 'string' && r.meal ? r.meal : null;
    }
    if (!meal) return ask(ctx, tid, 'meal', 'Happy to swap a meal! Which meal would you like instead?', ['R12']);
    const allergens = (sub.allergens || []).map(a => String(a.name || a).toLowerCase());
    const meals = ctx.items.of(sub);
    const m = meals.find(x => ctx.items.name(x) && ctx.items.name(x).toLowerCase().includes(meal.toLowerCase()));
    const mAll = m && Array.isArray(m.allergens) ? m.allergens.map(a => String(a).toLowerCase()) : null;
    const hit = allergens.find(a => meal.toLowerCase().includes(a.replace(/s$/, '')) || (mAll && mAll.includes(a)));
    if (hit) {
      await reply(ctx, tid, 'allergen', `Thanks for the request. We cannot swap to ${meal} because it contains ${hit}, which is declared on your subscription. Your box stays as it is, and we are glad to look at other options.`, ['R11', 'R12']);
      await setStatus(ctx, tid, 'allergen', 'solved');
      return { status: 'handled', summary: `Swap refused: ${hit} is a declared allergen. R11, R12` };
    }
    if (!mAll) return handoff(ctx, tid, 'kitchen-review', `swap to "${meal}": ingredients/availability unknown, kitchen review`, ['R12', 'R11', 'R24'], 'kitchen', 'Thanks! We are checking that meal is available and safe for you with our kitchen and will confirm today. Nothing changes until then.', 'pending');
    c.meal = meal;
  }

  // cutoff: receipt time is the ticket's own created_at when present
  let cuts = {};
  try { const k = await ctx.call('kitchen_get_cutoffs', {}); cuts = normCuts(k.cutoffs || k); } catch { /* fall back to policy */ }
  const receipt = localMs(c.created, tz) ?? nowMs;
  const polCut = { tue: p.tuesday_delivery_cutoff, thu: p.thursday_delivery_cutoff, sat: p.saturday_delivery_cutoff };
  let dn = String((sub && (sub.delivery_day || sub.day)) || '').slice(0, 3).toLowerCase();
  let baseMs = null;
  if (intent === 'address') {
    const od = order.delivery_date || order.deliver_on || order.delivery_at || order.delivered_at;
    const om = localMs(od, order.tz || order.timezone || tz);
    if (om == null) return handoff(ctx, tid, 'nodate', 'order has no delivery date', ['R6', 'R10'], 'kitchen');
    baseMs = Math.floor(om / DAY) * DAY;
    dn = dayOf(baseMs);
    c.orderDate = baseMs;
  }
  if (!dn) return handoff(ctx, tid, 'noday', 'no delivery day on the record', ['R6'], 'kitchen');
  const cutStr = cuts[dn] || polCut[dn] || null;
  if (!cutStr) return handoff(ctx, tid, 'nocutoff', `no packing cutoff established for ${dn}`, ['R6'], 'kitchen');
  if (cuts[dn] && polCut[dn] && !sameCut(cuts[dn], polCut[dn])) return handoff(ctx, tid, 'cutoff-mismatch', `kitchen cutoff "${cuts[dn]}" disagrees with policy "${polCut[dn]}"`, ['R6'], 'kitchen');
  if (intent !== 'address') {
    const asked = requestedDate(text, nowMs);
    if (asked != null) {
      if (dayOf(asked) !== dn) return handoff(ctx, tid, 'daymismatch', `requested date ${isoDay(asked)} is not a ${dn} delivery day of the subscription`, ['R2', 'R6', ...rulesBase], 'customer-care');
      baseMs = asked;
    } else if (/next week/i.test(text)) {
      let d = Math.floor(nowMs / DAY) * DAY;
      while (dayOf(d) !== dn) d += DAY;
      if (isoWeek(d) === isoWeek(nowMs)) d += 7 * DAY;
      baseMs = d;
    }
  }
  const eff = eligibleDelivery(receipt, dn, cutStr, p.late_change_week_offset, baseMs);
  facts(tid, { delivery: eff ? `${nice(eff.date)} (${isoWeek(eff.date)})${eff.late ? ', after cutoff' : ''}` : null });
  c.dn = dn;
  const effWeek = eff ? isoWeek(eff.date) : null;
  const effDate = eff ? isoDay(eff.date) : null;
  const plan = { tid, action: intent, meal: c.meal, subId, orderId: c.orderId, customer: who, office, rules: rulesBase.slice(), week: effWeek, date: effDate, late: eff.late, dn: c.dn, status: 'new', targetCutMs: eff.cutMs + (eff.late ? p.late_change_week_offset * 7 * DAY : 0), baseMs: baseMs };
  if (office) plan.rules.push('R22');

  if (intent === 'pause') {
    let until = (text.match(/\b\d{4}-W\d{2}\b/) || [])[0];
    if (!until) {
      const n = /(\d+)\s*weeks?/.exec(text.toLowerCase());
      if (n && eff) until = isoWeek(eff.date + (+n[1] + 0) * 7 * 86400000);
    }
    if (!until) {
      const r = await rd(ctx, { text, schema: { type: 'object', properties: { until_week: { type: ['string', 'null'] } } }, instructions: 'Return the ISO week (YYYY-Www) the customer wants the pause to last until, or null.' });
      if (r && /^\d{4}-W\d{2}$/.test(r.until_week || '')) until = r.until_week;
    }
    if (!until) return ask(ctx, tid, 'until', 'Happy to pause your box! Which week would you like your deliveries to start again?', ['R8']);
    plan.until = until;
  }
  if (intent === 'address') {
    let addr = extractAddress(text);
    if (!addr) {
      const r = await rd(ctx, { text, schema: { type: 'object', properties: { address: { type: ['string', 'null'] } } }, instructions: 'The complete new delivery address, or null if incomplete.' });
      addr = r && typeof r.address === 'string' ? r.address : null;
    }
    if (!addr || addr.length < 8) return ask(ctx, tid, 'addr', 'Of course! Could you send us the complete new delivery address, including the postcode?', ['R10']);
    plan.address = addr.trim();
    if (/invoice|\bbill\b|receipt/i.test(text)) { plan.invoice = true; plan.rules.push('R23'); }
    // a late change goes to the order of the later eligible delivery
    if (eff.late) {
      let ok = LATE_OK.test(text);
      if (!ok) { const r = await rd(ctx, { text, schema: { type: 'object', properties: { accepts_later_delivery: { type: ['boolean', 'null'] } } }, instructions: 'Does the customer say they are happy for the change to apply to a later delivery if the first one is too late?' }); ok = !!(r && r.accepts_later_delivery === true); }
      if (!ok) return ask(ctx, tid, 'late-consent', `Thanks! The packing cutoff for ${nice(eff.date - p.late_change_week_offset * 7 * DAY)} has already passed, so the new address could only apply from ${nice(eff.date)}. Shall we update that delivery instead?`, ['R5', 'R6', 'R10']);
    }
    if (eff.late) {
      const s = await ctx.call('orders_search', { customer: who });
      const ids = new Set((s.order_ids || s.orders || []).map(x => x.order_id || x.id || x));
      for (const m of text.match(new RegExp(`\\bO-${ID}`, 'gi')) || []) ids.add(m);
      ids.delete(c.orderId);
      let found = null;
      for (const id of ids) {
        let oo;
        try { const o = await ctx.call('orders_get', { order_id: id }); oo = o.order || o; } catch { continue; }
        const od = oo.delivery_date || oo.deliver_on || oo.delivery_at || oo.delivered_at;
        const om = localMs(od, oo.tz || oo.timezone || tz);
        const ow = oo.customer || oo.customer_id;
        if (om != null && Math.floor(om / DAY) * DAY === eff.date && (!ow || String(ow) === String(who))) { found = id; break; }
      }
      if (!found) return handoff(ctx, tid, 'late-order', `late address change: no order found for the following delivery ${effDate}`, ['R10', 'R6'], 'customer-care');
      plan.orderId = found;
    }
  }
  const wants = office ? wantList(ctx, { office: true, amountCents: 0, money: null }) : [];
  if (!wants.length && intent !== 'address') return reviewHandoff(ctx, plan);
  if (wants.length) { plan.waitText = 'As this is an office account, it needs a quick sign-off first.'; return needApprovals(ctx, plan, wants); }
  return executeChange(ctx, plan);
}

/** R24: subscription skip/pause/swap need a human review and no review mechanism is confirmed: hand to a person, change nothing. */
async function reviewHandoff(ctx, plan) {
  const { tid, action } = plan;
  const when = plan.date ? `${nice(Date.parse(plan.date))} (week ${plan.week})` : 'the next eligible delivery';
  const what = action === 'skip' ? `skip of the ${when} box` : action === 'pause' ? `pause from ${when} until week ${plan.until}` : `swap to ${plan.meal} from the ${when} box`;
  const late = plan.late ? ' The packing cutoff for the earlier delivery has passed, so it would apply to this later delivery.' : '';
  const ch = action === 'swap' ? 'kitchen' : 'customer-care';
  plan.status = 'review';
  ctx.state.set(`plan:${tid}`, plan);
  return handoff(ctx, tid, 'review', `${what} needs human review before subscription_${action} is called; nothing executed`, [...plan.rules, 'R24'], ch,
    `Thanks, we have your request for a ${what}.${late} Our team reviews these personally, so nothing has changed yet. We will confirm as soon as it is done, today.`, 'pending');
}

async function executeChange(ctx, plan) {
  const { tid, action } = plan;
  if (action !== 'address') return reviewHandoff(ctx, plan);
  await ctx.effect('orders_update_address', { order_id: plan.orderId, address: plan.address }, { key: `addr:${plan.tid}:${plan.orderId}` });
  let outcome = `Your delivery address is updated to ${plan.address} for the delivery on ${nice(Date.parse(plan.date))} (${plan.date}).`;
  if (plan.late) outcome += ' The packing cutoff for the earlier delivery had already passed, so this applies to the following delivery, as you agreed.';
  if (plan.invoice) {
    const ch = plan.office ? strip(P(ctx).office_approval_channel) : strip(P(ctx).accounts_approval_channel);
    await ctx.effect('teamchat_post', { channel: ch, text: noteText(tid, `address changed on ${plan.orderId} to ${plan.address}; customer also asks for the invoice address to be corrected: not done, for Tomás/Accounts to review`, [...plan.rules]) }, { key: `invoice:${tid}` });
    outcome += ' You also asked about the invoice: we have passed that to the team to review, so it has not been corrected yet and we will come back to you on it.';
  }
  await reply(ctx, tid, 'done', `All done! ${outcome}`, plan.rules);
  await setStatus(ctx, tid, 'done', 'solved');
  plan.status = 'done';
  ctx.state.set(`plan:${tid}`, plan);
  return { status: 'handled', summary: `address changed on ${plan.orderId} for ${plan.date}. ${plan.rules.join(', ')}` };
}

// ---------- complaints ----------
async function complaintFlow(c) {
  const { ctx, tid, text, customer, intent } = c;
  const p = P(ctx);
  const rules = intent === 'missing' ? ['R13', 'R14', 'R15'] : intent === 'spoiled' ? ['R13', 'R14', 'R16'] : ['R13', 'R14', 'R17'];
  let oid = c.orderId;
  if (!oid && customer) { const s = await ctx.call('orders_search', { customer }); const ids = s.order_ids || s.orders || []; if (ids.length === 1) oid = ids[0].order_id || ids[0].id || ids[0]; }
  if (!oid) return ask(ctx, tid, 'order', 'Sorry about that! Could you send us your order number so we can look into it?', ['R1', ...rules]);
  const o0 = await ctx.call('orders_get', { order_id: oid });
  const order = o0.order || o0;
  const owner = order.customer || order.customer_id;
  if (customer && owner && String(owner) !== String(customer)) return handoff(ctx, tid, 'owner', 'ticket customer does not own the order', ['R1'], 'customer-care');
  const who = owner || customer;
  const bits = [];
  const sm = text.match(/(?:refund|credit|[£€$])\s*(\d+(?:[.,]\d{1,2})?)|(\d+[.,]\d{2})/i);
  if (sm) bits.push(`customer asks ${ctx.money.fmt(ctx.money.toCents(Number((sm[1] || sm[2]).replace(',', '.'))))}`);
  const ls = ctx.items.of(order).filter(l => ctx.items.price(l) != null);
  if (ls.length) bits.push('order lines ' + ls.map(l => `${ctx.items.name(l)} ${ctx.money.fmt(ctx.money.fromWorld(ctx.items.price(l)))}`).join(', '));
  if (order.total != null) bits.push(`order total ${ctx.money.fmt(ctx.money.fromWorld(order.total))}`);
  facts(tid, { orderId: oid, customer: who, amount: bits.join('; ') || null });

  // R3/R4 duplicates: earlier ticket from same customer, same order and same complaint kind
  let contactMs = ctx.now;
  const s = await ctx.call('helpdesk_search', { query: oid });
  const ids = (s.ticket_ids || s.tickets || []).map(x => x.ticket_id || x.id || x).filter(x => x !== tid);
  for (const oid2 of ids) {
    const r = await ctx.call('helpdesk_get_ticket', { ticket_id: oid2 });
    const t2 = r.ticket || r;
    if (r.merged_into || t2.merged_into) continue;
    if (intentOf(r.text || t2.text) !== intent) continue;
    const c2 = t2.customer || t2.customer_id;
    if (c2 && who && String(c2) !== String(who)) continue;
    const mine = (await ctx.call('helpdesk_get_ticket', { ticket_id: tid }));
    const tm = x => Date.parse((x.ticket || x).created_at || (x.ticket || x).created || '') || null;
    const a = tm(r), b = tm(mine);
    const earlier = a != null && b != null ? a < b : String(oid2).localeCompare(String(tid), undefined, { numeric: true }) < 0;
    if (earlier) {
      await ctx.effect('helpdesk_merge', { ticket_id: tid, into_ticket_id: oid2 }, { key: `merge:${tid}:${oid2}` });
      return { status: 'handled', summary: `Duplicate ${intent} complaint on ${oid} merged into ${oid2}; acted on once there. R3, R4` };
    }
  }

  if (order.final_sale || order.gift_card) return handoff(ctx, tid, 'special', `${order.final_sale ? 'final-sale' : 'gift-card'} order, Accounts review`, ['R20', ...rules], strip(p.accounts_approval_channel));
  const tz = order.tz || order.timezone || p.kitchen_timezone;
  const deliveredAt = order.delivered_at || order.delivered_on;
  if (!deliveredAt) return handoff(ctx, tid, 'nodate', 'delivery time unknown', ['R13'], strip(p.accounts_approval_channel));
  const deliveredMs = localMs(deliveredAt, tz);
  const contactL = localMs(c.created, tz) ?? local(contactMs, tz);
  if (deliveredMs == null) return handoff(ctx, tid, 'nodate', 'delivery time unreadable', ['R13'], strip(p.accounts_approval_channel));
  const age = Math.floor((contactL - deliveredMs) / DAY);
  // R14: deadline = local delivery timestamp + window; contact at the deadline is eligible
  if (contactL > deliveredMs + p.complaint_contact_window * DAY) {
    return handoff(ctx, tid, 'late', `complaint ${age} days after delivery (window ${p.complaint_contact_window})`, ['R13', 'R14'], strip(p.accounts_approval_channel),
      'Thanks for letting us know and sorry for the trouble. As this is past our contact window, a colleague will review it personally and come back to you today.');
  }

  // photo for spoiled
  if (intent === 'spoiled') {
    let photo = /photo|picture|image|attach|\.jpe?g|\.png/i.test(text);
    if (!photo) { const r = await rd(ctx, { text, schema: { type: 'object', properties: { has_photo: { type: ['boolean', 'null'] } } }, instructions: 'Does the message include or mention an attached photo of the problem?' }); photo = !!(r && r.has_photo); }
    if (!photo) return ask(ctx, tid, 'photo', 'Sorry about that! Could you send us a photo of the spoiled item so we can make it right?', ['R16', 'R18']);
  }
  if (intent === 'damaged') return handoff(ctx, tid, 'damaged', 'damaged item: Accounts to confirm the amount', ['R17', 'R18'], strip(p.accounts_approval_channel));

  // price
  const pay = await ctx.call('payments_get', { order_id: oid });
  const lines = ctx.items.of(order);
  const r = await rd(ctx, { text, schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'string' } } } }, instructions: 'Names of the meals or items that are missing/spoiled.' });
  const named = (r && Array.isArray(r.items) ? r.items : []).map(x => String(x).toLowerCase());
  let chosen = lines.filter(l => { const n = String(ctx.items.name(l) || '').toLowerCase(); return n && (text.toLowerCase().includes(n) || named.some(w => n.includes(w) || w.includes(n))); });
  if (!chosen.length && lines.length === 1) chosen = lines;
  if (!lines.length) return handoff(ctx, tid, 'price', 'timely claim; meal price not available on the order, Accounts to verify the price before any money moves', ['R18', ...rules], strip(p.accounts_approval_channel),
    'Sorry about that! Thanks for letting us know in good time. Our accounts team is verifying the price of the item and will come back to you today.');
  if (!chosen.length) return ask(ctx, tid, 'item', 'Sorry about that! Which meal was affected?', rules);
  let amount = 0;
  for (const l of chosen) {
    const pr = ctx.items.price(l);
    if (pr == null) return handoff(ctx, tid, 'price', 'meal price cannot be verified, Accounts review', ['R18', ...rules], strip(p.accounts_approval_channel));
    amount += Math.floor(ctx.money.fromWorld(pr) * ctx.items.qty(l));
  }
  const remaining = pay.remaining ?? pay.remaining_cents;
  if (amount <= 0 || remaining == null || amount > ctx.money.fromWorld(remaining)) return handoff(ctx, tid, 'balance', `amount ${ctx.money.fmt(amount)} vs remaining balance, Accounts review`, ['R19', ...rules], strip(p.accounts_approval_channel));
  const itemKey = chosen.map(l => ctx.items.name(l)).sort().join('+').toLowerCase();
  const prior = ctx.state.get(`comp:${oid}:${itemKey}`);
  if (prior && prior !== tid) return handoff(ctx, tid, 'prior', 'item already compensated', ['R19', 'R4'], strip(p.accounts_approval_channel));

  const office = isOffice(ctx, who);
  const action = intent === 'missing' ? 'refund' : 'credit';
  const plan = { tid, action, orderId: oid, customer: who, office, amountCents: amount, itemKey, rules: [...rules, 'R18', 'R19'], status: 'new' };
  if (office) plan.rules.push('R22');
  const wants = [];
  if (office) wants.push({ channel: p.office_approval_channel, amountCents: amount, why: `Office ${action} ${ctx.money.fmt(amount)}` });
  if (action === 'refund' && amount >= p.refund_approval_limit) { plan.rules.push('R21'); wants.push({ channel: p.accounts_approval_channel, amountCents: amount, why: `Refund ${ctx.money.fmt(amount)}` }); }
  if (action === 'credit') { plan.rules.push('R24'); wants.push({ channel: p.accounts_approval_channel, amountCents: amount, why: `Store credit ${ctx.money.fmt(amount)}` }); }
  if (wants.length) return needApprovals(ctx, plan, wants);
  return executeMoney(ctx, plan);
}

async function executeMoney(ctx, plan) {
  const { tid, orderId, amountCents, action } = plan;
  const opts = { key: `${action}:${tid}:${orderId}:${plan.itemKey}` };
  const big = (plan.approvals || []).find(a => a.channel && String(a.channel).replace('#', '') === strip(P(ctx).accounts_approval_channel));
  if (big) opts.approvalId = big.id;
  else if (plan.approvals?.length) opts.approvalId = plan.approvals[0].id;
  ctx.state.set(`comp:${orderId}:${plan.itemKey}`, tid);
  const tool = action === 'refund' ? 'payments_refund' : 'payments_issue_credit';
  const args = { order_id: orderId, amount: ctx.money.toWorld(amountCents), reason: `${action} ${plan.itemKey} ticket ${tid}` };
  let r;
  try { r = await ctx.effect(tool, args, opts); }
  catch (e) {
    if (e.attemptsExhausted || /exceeds_remaining/.test(String(e.message))) return handoff(ctx, tid, 'payfail', `${tool} failed: ${e.message}`, ['R19', ...plan.rules], strip(P(ctx).accounts_approval_channel));
    throw e;
  }
  const settled = /settled|completed/i.test(String(r?.status || r?.state || ''));
  if (action === 'refund' && !settled) {
    ctx.state.set(`refund:${orderId}`, tid);
    plan.status = 'awaiting';
    ctx.state.set(`plan:${tid}`, plan);
    await reply(ctx, tid, 'refund', `Sorry about the missing item. We have sent a refund of ${ctx.money.fmt(amountCents)} to your card. It is waiting to settle and can take a few days to show; we will confirm when it does.`, [...plan.rules, 'R28']);
    await setStatus(ctx, tid, 'refund', 'pending');
    return { status: 'handled', summary: `Refund ${ctx.money.fmt(amountCents)} requested on ${orderId}, awaiting settlement. ${plan.rules.join(', ')}, R28` };
  }
  plan.status = 'done';
  ctx.state.set(`plan:${tid}`, plan);
  const what = action === 'refund' ? `a refund of ${ctx.money.fmt(amountCents)} to your card` : `${ctx.money.fmt(amountCents)} of store credit on your account`;
  await reply(ctx, tid, 'paid', `Sorry about that! We have issued ${what}.`, plan.rules);
  await setStatus(ctx, tid, 'paid', 'solved');
  return { status: 'handled', summary: `${action} ${ctx.money.fmt(amountCents)} on ${orderId} done. ${plan.rules.join(', ')}` };
}

// ---------- approval.decided ----------
async function onApproval(delivery, ctx) {
  const pl = delivery.payload || {};
  const id = pl.approval_id;
  const eventId = pl.event_id || `${id}:${pl.decision}`;
  const tid = ctx.state.get(`appr:${id}`) || pl.subject;
  const dec = ctx.approvals.decide(id, pl.decision, eventId);
  if (!dec || !dec.approval) return { status: 'rejected', summary: `unknown approval ${id} (R25)` };
  if (dec.first === false) return { status: 'handled', summary: `Duplicate decision for ${id}, nothing repeated. R25, R27` };
  const plan = ctx.state.get(`plan:${tid}`);
  if (!plan) return { status: 'rejected', summary: `approval ${id} not correlated with a stored request (R25)` };
  return ctx.lock(`ticket:${tid}`, async () => {
    let verified = null;
    try { const g = await ctx.call('teamchat_get_approval', { approval_id: id }); const a = g.approval || g; verified = String(a.status || a.decision || '').toLowerCase() || null; } catch { verified = null; }
    if (verified === 'pending') return { status: 'deferred', summary: `Approval ${id} is still pending in team chat; nothing executed. R25` };
    const approved = /^approved?$/i.test(String(dec.approval.decision || pl.decision)) && (!verified || /^approved?$/.test(verified));
    if (verified && /^(approved?|rejected?)$/.test(verified) && /^approved?$/.test(verified) !== /^approved?$/i.test(String(pl.decision))) {
      return handoff(ctx, tid, 'approval-mismatch', `approval ${id}: event says ${pl.decision} but team chat says ${verified}`, ['R25', ...plan.rules], 'customer-care');
    }
    if (!approved) {
      plan.status = 'rejected';
      ctx.state.set(`plan:${tid}`, plan);
      await reply(ctx, tid, 'rejected', 'Thank you for your patience. After review we are not able to go ahead with this request, so nothing has been changed or paid. If you would like to talk it through, just reply and a colleague will help.', ['R26', ...plan.rules]);
      await setStatus(ctx, tid, 'rejected', 'solved');
      return { status: 'handled', summary: `Approval ${id} rejected; no action taken. R26` };
    }
    const all = plan.approvals.every(a => /^approved?$/i.test(String(ctx.approvals.get(a.id)?.decision || '')));
    if (!all) return { status: 'deferred', summary: `Approval ${id} recorded; waiting for the other approval. R22, R25` };
    if (plan.status === 'done' || plan.status === 'awaiting') return { status: 'handled', summary: 'already executed (R27)' };
    if (plan.targetCutMs && local(ctx.now, P(ctx).kitchen_timezone) > plan.targetCutMs) {
      return handoff(ctx, tid, 'closed-run', `approval arrived after the packing cutoff for ${plan.date}; kitchen review, nothing executed`, ['R6', 'R25', ...plan.rules], 'kitchen',
        'Thanks for your patience. Approval came through after the packing cutoff, so our kitchen team is checking the right delivery for this change and will confirm today. Nothing has changed yet.');
    }
    if (plan.action === 'refund' || plan.action === 'credit') return executeMoney(ctx, plan);
    return executeChange(ctx, plan);
  });
}

// ---------- refund.settled ----------
async function onSettled(delivery, ctx) {
  const pl = delivery.payload || {};
  const oid = pl.order_id || pl.order?.order_id;
  const tid = (oid && ctx.state.get(`refund:${oid}`)) || pl.ticket_id;
  if (!tid) return { status: 'handled', summary: 'Settlement with no recorded refund; nothing to do. R28' };
  const plan = ctx.state.get(`plan:${tid}`) || {};
  if (plan.status === 'done') return { status: 'handled', summary: 'Settlement already processed. R28, R27' };
  const pay = await ctx.call('payments_get', { order_id: oid });
  const refunded = pay.refunded ?? pay.refunded_cents ?? 0;
  if (!(refunded > 0)) return { status: 'deferred', summary: 'Payment state does not show the refund yet. R28' };
  await reply(ctx, tid, 'settled', 'Good news: your refund has settled and is on its way back to your card.', ['R28']);
  await setStatus(ctx, tid, 'settled', 'solved');
  plan.status = 'done';
  ctx.state.set(`plan:${tid}`, plan);
  return { status: 'handled', summary: `Refund on ${oid} settled; ticket ${tid} closed. R28` };
}

// ---------- weekly packing report ----------
async function onReport(delivery, ctx) {
  const tz = P(ctx).kitchen_timezone;
  const pl = delivery.payload || {};
  let week = pl.week;
  if (!week) {
    const nowL = local(ctx.now, tz);
    week = isoWeek(nowL + (P(ctx).packing_report_week_offset || -1) * 7 * 86400000);
  }
  const start = weekMonday(week), end = start + 7 * 86400000;
  const acts = (ctx.state.get('acts') || []).filter(a => { const m = Date.parse(a.at); return m >= start && m < end; });
  const by = {};
  for (const a of acts) { by[a.day] = by[a.day] || { skip: 0, pause: 0, swap: 0 }; by[a.day][a.type]++; }
  const summary = JSON.stringify({ week, by_delivery_day: by });
  await ctx.effect('kitchen_file_packing_report', { week, summary }, { key: `report:${week}` });
  return { status: 'handled', summary: `Packing report for ${week} filed: ${acts.length} confirmed changes. R33, R34` };
}

export async function handle(delivery, ctx) {
  const k = delivery.kind;
  if (k === 'ticket.created' || k === 'ticket.new') return onTicket(delivery, ctx);
  if (k === 'approval.decided') return onApproval(delivery, ctx);
  if (k === 'refund.settled') return onSettled(delivery, ctx);
  if (String(k).startsWith('schedule.')) return onReport(delivery, ctx);
  return { status: 'rejected', summary: `unknown delivery kind ${k}` };
}
