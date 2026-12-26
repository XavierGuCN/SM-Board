// Only the Access-protected administration Worker serves this static page.
export const adminPage = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="same-origin">
<title>Accounts · SM Board</title>
<style>
:root {
  color-scheme: light;
  --ink:#181818; --text:#303030; --muted:#6d6d6d; --border:#d5d5d5; --line:#e5e5e5;
  --panel:#fff; --canvas:#f8f8f8; --hover:#ededed; --accent:#242424; --on:#fafafa; --error:#b22e2e;
  font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",sans-serif;
  background:var(--canvas); color:var(--text)
}
@media(prefers-color-scheme:dark){
  :root {
    color-scheme: dark;
    --ink:#e6e6e6; --text:#d5d5d5; --muted:#ababab; --border:#525252; --line:#424242;
    --panel:#303030; --canvas:#242424; --hover:#404040; --accent:#d9d9d9; --on:#292929; --error:#ff9494
  }
}
* { box-sizing:border-box }
[hidden] { display:none !important }
body,h1,h2,p { margin:0 }
header { background:var(--panel); border-bottom:1px solid var(--line) }
nav,main { max-width:924px; margin:auto; padding:0 24px }
nav,.bar,.buttons,.actions { display:flex; align-items:center; gap:8px }
nav { height:62px }
nav strong { font-size:17px; letter-spacing:-.5px; color:var(--ink) }
nav span { border-left:1px solid var(--line); margin-left:8px; padding-left:16px; color:var(--muted) }
nav a { margin-left:auto; padding:8px; text-decoration:none; color:var(--text); font-size:13px }
nav a:hover { text-decoration:underline }
main { padding-top:44px; padding-bottom:32px }
h1,h2 { color:var(--ink); font-weight:600; letter-spacing:-.025em }
h1 { font-size:23px; margin-right:auto }
h2 { font-size:18px }
button,input { background:transparent; color:inherit; font:inherit; border:1px solid var(--border); border-radius:7px; padding:7px 12px }
button { cursor:pointer; white-space:nowrap; font-weight:500; font-size:13px }
button:hover { background:var(--hover) }
button:disabled { opacity:.55; cursor:wait }
button.primary { background:var(--accent); color:var(--on); border-color:var(--accent) }
button.primary:hover { filter:brightness(1.15) }
button:focus-visible,input:focus-visible,a:focus-visible { outline:2px solid var(--muted); outline-offset:2px }
#notice { margin:6px 0 12px; min-height:20px }
#notice,small,td,th,.hint { color:var(--muted); font-size:13px }
.error { color:var(--error) !important }
.surface { background:var(--panel); border:1px solid var(--line); border-radius:11px; overflow:hidden }
table { width:100%; border-collapse:collapse }
th,td { padding:13px 17px; text-align:left; border-bottom:1px solid var(--line) }
th { font-size:12px; font-weight:500; background:var(--canvas) }
th:last-child { text-align:right }
td:first-child { font:14px/1.4 ui-monospace,Consolas,monospace; color:var(--ink); overflow-wrap:anywhere }
td:nth-child(2) { white-space:nowrap }
tr:last-child td { border:0 }
.badge { color:var(--text); display:inline-flex; align-items:center; gap:7px }
.badge::before { content:""; height:7px; width:7px; border-radius:50%; background:currentColor }
.disabled { color:var(--muted) }
.disabled::before { background:transparent; box-shadow:inset 0 0 0 1px currentColor }
.actions,.buttons { justify-content:flex-end }
.actions button { font-size:12px; padding:6px 10px }
#empty { padding:36px 12px; text-align:center; color:var(--muted) }
dialog { width:min(390px,94vw); background:var(--panel); color:inherit; border:1px solid var(--line); border-radius:12px; padding:22px; box-shadow:0 16px 46px #0002 }
dialog::backdrop { background:#1117 }
label { display:block; margin-top:17px; font-weight:500 }
input { display:block; width:100%; margin:6px 0 3px; font-size:16px }
small { font-weight:400; font-size:12px }
.buttons { margin-top:22px }
.hint,.error { overflow-wrap:anywhere }
dialog p:not(:empty) { margin-top:12px }
@media(max-width:670px){
  main,nav { padding-left:15px; padding-right:15px }
  nav span { display:none }
  nav a { padding-inline:2px }
  nav button { padding-inline:8px }
  main { padding-top:24px }
  h1 { font-size:20px }
  .bar button { padding:8px }
  table,tbody { display:block }
  thead { display:none }
  tr { display:grid; align-items:center; gap:5px 10px; padding:16px; border-bottom:1px solid var(--line); grid-template-columns:minmax(0,1fr) auto }
  tr:last-child,td { border:0 }
  td { padding:0 }
  td:nth-child(3) { grid-column:2; grid-row:1 }
  td:nth-child(2),td:last-child { grid-column:1/-1 }
  .actions { justify-content:flex-start; margin-top:8px }
  .actions button { padding:8px 11px }
}
</style>
</head>
<body>
<header>
  <nav>
    <svg width="32" height="32" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="34" height="34" rx="9" fill="var(--accent)"/>
      <g stroke="var(--on)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M10.5 12V22Q10.5 25 14 25H21M14 11H22Q25 11 25 14V20"/>
        <path d="m21.5 17.5 3.5 3.4 3.5-3.4M7 18.5l3.5-3.4 3.5 3.4"/>
      </g>
      <g fill="var(--on)">
        <rect x="7" y="7" width="8" height="8" rx="2.5"/>
        <rect x="21" y="21" width="8" height="8" rx="2.5"/>
      </g>
    </svg>
    <strong>SM Board</strong><span>Administration</span>
    <a href="/library">My Projects</a>
    <form action="/logout" method="post"><button type="submit">Sign out</button></form>
  </nav>
</header>
<main>
  <div class="bar">
    <h1>Accounts</h1>
    <button id="refresh">Refresh</button>
    <button class="primary" id="add">Create account</button>
  </div>
  <p role="status" id="notice"></p>
  <section class="surface" aria-label="Accounts">
    <table hidden>
      <thead><tr><th>Username</th><th>Created</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody></tbody>
    </table>
    <p id="empty">Loading accounts…</p>
  </section>
</main>
<dialog aria-labelledby="title">
  <form method="post" autocomplete="off">
    <h2 id="title"></h2>
    <p id="details" class="hint"></p>
    <label id="userField">Username
      <input id="username" required pattern="[A-Za-z0-9._\-]{3,48}" minlength="3" maxlength="48" autocapitalize="none" spellcheck="false" autocomplete="off">
      <small>3–48 letters, numbers, periods, underscores or hyphens</small>
    </label>
    <label id="passwordField">New password
      <input id="password" required minlength="6" maxlength="256" type="password" autocomplete="new-password" aria-describedby="passwordHint">
      <small id="passwordHint">6–128 characters, case-insensitive</small>
    </label>
    <label id="confirmField">Confirm password
      <input id="confirmation" required minlength="6" maxlength="256" type="password" autocomplete="new-password" aria-describedby="error">
    </label>
    <p class="error" role="alert" id="error"></p>
    <div class="buttons">
      <button type="button" id="cancel">Cancel</button>
      <button class="primary" id="submit"></button>
    </div>
  </form>
</dialog>
<script>
'use strict'
const byId = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog')
const form = dialog.querySelector('form')
const username = byId('username')
const password = byId('password')
const confirmation = byId('confirmation')
const table = document.querySelector('table')
const empty = byId('empty')
const notice = byId('notice')
const date = new Intl.DateTimeFormat('en', {dateStyle:'medium'})
let pending = false
let change

function lock(value) {
  pending = value
  for (const button of document.querySelectorAll('button')) button.disabled = value
  for (const input of form.querySelectorAll('input')) input.readOnly = value
}
function edit(op, user) {
  if (pending) return
  form.reset()
  const create = op === 'create'
  change = create ? {op} : {op, id:user.id}
  const labels = {create:'Create account', reset:'Reset password', enable:'Enable account', disable:'Disable account'}
  byId('title').textContent = byId('submit').textContent = labels[op]
  byId('error').textContent = ''
  byId('details').textContent = create ? '' : user.username + (op === 'disable'
    ? ' will lose cloud access. Their saved projects will be retained.' : op === 'reset'
    ? ' will need the new password to sign in again.' : ' will regain cloud access.')
  username.disabled = byId('userField').hidden = !create
  password.disabled = byId('passwordField').hidden = !create && op !== 'reset'
  confirmation.disabled = byId('confirmField').hidden = password.disabled
  confirmation.removeAttribute('aria-invalid')
  dialog.showModal()
  const focus = create ? username : op === 'reset' ? password : byId('cancel')
  focus.focus()
}
function render(users) {
  const body = table.tBodies[0]
  body.replaceChildren()
  table.hidden = !users.length
  empty.hidden = !!users.length
  empty.textContent = 'No accounts yet.'
  for (const user of users) {
    const row = body.insertRow()
    row.insertCell().textContent = user.username
    row.insertCell().textContent = date.format(new Date(user.createdAt))
    const badge = document.createElement('span')
    badge.className = user.disabled ? 'badge disabled' : 'badge'
    badge.textContent = user.disabled ? 'Disabled' : 'Active'
    row.insertCell().append(badge)
    const actions = document.createElement('div')
    actions.className = 'actions'
    for (const op of ['reset', user.disabled ? 'enable' : 'disable']) {
      const button = document.createElement('button')
      button.textContent = {reset:'Reset password', enable:'Enable', disable:'Disable'}[op]
      button.addEventListener('click', () => edit(op, user))
      actions.append(button)
    }
    row.insertCell().append(actions)
  }
}
async function request(action) {
  if (pending) return
  lock(true)
  const feedback = action ? byId('error') : notice
  feedback.textContent = action ? 'Saving…' : 'Loading accounts…'
  notice.classList.remove('error')
  try {
    const response = await fetch('/users', {
      method:action ? 'POST' : 'GET',
      headers:{'X-SM-Board':'1', ...(action && {'Content-Type':'application/json'})},
      body:action && JSON.stringify(action),
      credentials:'same-origin', referrerPolicy:'same-origin', cache:'no-store', redirect:'error',
      signal:AbortSignal.timeout(30000)
    })
    if (!response.ok) {
      const errors = {
        400:'Check the account details and try again.',
        401:'Your session expired. Reload this page to sign in.',
        403:'Access denied. Reload this page to sign in.',
        404:'This account was removed. Refresh the list.',
        409:'That username is already in use.',
        429:'Too many requests. Please try again later.',
        500:'The account request failed. Refresh the account list and try again.',
        503:'The account service is temporarily unavailable. Try again in a moment.'
      }
      feedback.textContent = errors[response.status] || 'Account service unavailable. Please try again.'
      feedback.classList.add('error')
      if (response.status === 409 && !username.disabled) username.select()
      return
    }
    const data = await response.json()
    render(data.users)
    if (action) {
      dialog.close()
      notice.textContent = {create:'Account created.', reset:'Password reset.', enable:'Account enabled.', disable:'Account disabled.'}[action.op]
    } else {
      notice.textContent = data.users.length === 1 ? '1 account' : data.users.length + ' accounts'
    }
  } catch {
    feedback.classList.add('error')
    feedback.textContent = 'Could not reach the account service. Reload this page and try again.'
  } finally {
    if (!empty.hidden && !action && notice.classList.contains('error')) empty.textContent = 'Accounts unavailable.'
    lock(false)
  }
}
byId('add').onclick = () => edit('create')
byId('refresh').onclick = () => request()
byId('cancel').onclick = () => dialog.close()
dialog.oncancel = (e) => { if (pending) e.preventDefault() }
dialog.onclose = () => { form.reset(); change = undefined }
form.oninput = () => {
  confirmation.removeAttribute('aria-invalid')
  byId('error').textContent = ''
}
form.onsubmit = (event) => {
  event.preventDefault()
  if (pending || !change) return
  const action = {...change}
  if (!username.disabled) action.username = username.value
  if (!password.disabled) {
    const length = Array.from(password.value).length
    if (length < 6 || length > 128 || !password.value.trim()) {
      byId('error').textContent = 'Use a password of 6–128 characters.'
      password.focus()
      return
    }
    if (password.value.toLowerCase() !== confirmation.value.toLowerCase()) {
      byId('error').textContent = 'Passwords do not match.'
      confirmation.setAttribute('aria-invalid', 'true')
      confirmation.focus()
      confirmation.select()
      return
    }
    action.password = password.value
  }
  request(action)
}
window.addEventListener('pagehide', () => form.reset())
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload() })
request()
</script>
</body>
</html>`
