const $ = (s) => document.querySelector(s)
const main = $('main'),
  dialog = $('dialog')
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const ic = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`
const icons = () => lucide.createIcons()
const btn = (a, t, cls = '', id = '') =>
  `<button type="button" class="${cls}" data-act="${a}" data-id="${id}">${t}</button>`
const date = (d) =>
  new Date(d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
const shownDate = (d) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const badge = (s) => `<span class="badge ${s}">${s}</span>`
const empty = (title, body = '') => `<div class="panel empty">${ic('inbox')}<h3>${title}</h3>${body}</div>`
const opts = (items, value) =>
  items.map((i) => `<option ${value === i ? 'selected' : ''}>${esc(i)}</option>`).join('')
const field = (name, label, value = '', type = 'text', more = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" required ${more}></label>`
const select = (name, label, items, value) =>
  `<label>${label}<select required name="${name}">${opts(items, value)}</select></label>`
const form = (id, fields, submit) =>
  `<form class="stack" id="${id}">${fields}<p class="error" role="alert"></p><button class="primary">${submit}</button></form>`
const skillPicker = (values) =>
  `<fieldset><legend>Skills</legend><input type="search" class="skillSearch" aria-label="Find a skill" placeholder="Find a skill"><div class="tags picker">${D.skills.map((s) => `<label><input name="skills" type="checkbox" value="${s}" ${values?.includes(s) ? 'checked' : ''}>${s}</label>`).join('')}</div></fieldset>`
let D,
  U,
  page,
  notice,
  filter = {},
  boardView = 'split',
  dashboardMode = false,
  previewId,
  resultIds = [],
  previewSection = 'overview',
  busy = false
const findPost = (id) => D.posts.find((p) => p._id === id)
const application = (id) => D.applications.find((a) => a.post === id)
function toast(message) {
  clearTimeout(notice)
  $('#toast').textContent = message
  notice = setTimeout(() => ($('#toast').textContent = ''), 3500)
}
async function api(path, method = 'GET', body = {}) {
  const r = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-SkillBridge': '1' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })
  const result = await r.json()
  if (!r.ok) throw Object.assign(Error(result.error || 'Request failed.'), { status: r.status })
  return result
}
function modal(title, content) {
  dialog.innerHTML = `<div class="between modalHead"><h2 id="dialog-title">${title}</h2><button data-act="dismiss" class="icon" aria-label="Close dialog">${ic('x')}</button></div>${content}`
  icons()
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  dialog
    .querySelector('input:not([type=hidden],[type=checkbox],[type=radio],#currentPlace,#employerCollege)')
    ?.focus()
}
function campusLine(info) {
  return [info.district, info.state, info.pin ? 'PIN ' + info.pin : '', 'AISHE code ' + info.code]
    .filter(Boolean)
    .join(' · ')
}
function campusLabel(user) {
  const info = user.institution
  return info ? info.name + ' · ' + campusLine(info) : user.college
}
function campusFacts(info, copyable = false) {
  if (!info) return ''
  const location = [info.district, info.state, 'India'].filter(Boolean).join(', ')
  const row = (label, id, value) => `<div class="campusRow">
    <div><dt>${label}</dt><dd id="${id}">${esc(value)}</dd></div>
    ${copyable ? `<button type="button" class="link" data-act="copy-campus" data-id="${id}" aria-label="Copy ${label}">Copy</button>` : ''}</div>`
  return `<dl class="campusFacts">
    ${row('Institution name', 'campusName', info.applicationName || info.name)}
    ${row('College location', 'campusLocation', location)}
    </dl><small>${esc([info.pin && 'PIN ' + info.pin, info.institutionType, info.management, 'AISHE ' + info.code].filter(Boolean).join(' · '))}</small>`
}
function institutionField(value = '', helper = false) {
  const info = (helper || value) && U?.institution
  const search = `<label>${helper ? 'Search colleges and universities' : 'College or university'}<input type="search" name="collegeSearch" value="${helper ? '' : esc(info?.name || value)}" placeholder="Name, district, PIN or AISHE code" ${helper ? 'id="employerCollege"' : 'required'} autocomplete="off" aria-describedby="schoolHelp"></label>
    <div class="collegeFilters"><select aria-label="Institution category" data-college-group>
      <option value="">All institutions</option>${Object.entries(D.institutionGroups || {})
        .map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`)
        .join('')}
    </select><button type="button" class="link" data-browse-colleges>Browse all</button></div>
    <small id="schoolHelp">${(D.institutionCount || 0).toLocaleString('en-IN')} institutions in India. Search by name or abbreviation, such as RKGIT.</small>
    <div class="choices" aria-live="polite"></div>`
  if (helper)
    return `<section class="school collegeHelp" aria-labelledby="collegeHeading">
      <h3 id="collegeHeading">${ic('graduation-cap')} College or university</h3>
      <p>For “School location” in higher education, use your campus location. Check the district and state before copying.</p>
      <div id="schoolSelected" role="status">${campusFacts(info, true)}</div>
      <small id="campusCopyStatus" role="status"></small>
      <details ${info ? '' : 'open'}><summary>${info ? 'Look up a different college' : 'Find your institution'}</summary>${search}</details>
      <small>This lookup won’t change your profile. If the employer’s list omits your college, try the full name or choose “Other” if offered.</small>
    </section>`
  return `<div class="school">${search}
    <input type="hidden" name="college" value="${esc(info?.code || value)}">
    <div id="schoolSelected" role="status">${info ? esc(campusLine(info)) : ''}</div></div>`
}
async function copyCampus(id) {
  if (!['campusName', 'campusLocation'].includes(id)) return
  const field = dialog.querySelector('#' + id)
  const status = dialog.querySelector('#campusCopyStatus')
  if (!field || !status) return
  try {
    await navigator.clipboard.writeText(field.textContent)
    status.textContent = (id === 'campusName' ? 'Institution name' : 'College location') + ' copied.'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(field)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    status.textContent = 'Text selected. Use Copy on your device.'
  }
}
let schoolTimer,
  schoolSeq = 0
function lookup(input, offset = 0, browse = false) {
  const school = input.closest('.school'),
    box = school.querySelector('.choices')
  const hidden = school.querySelector('[name=college]')
  const group = school.querySelector('[data-college-group]').value
  const q = browse ? '' : input.value.trim(),
    seq = ++schoolSeq
  school.dataset.browse = String(browse)
  clearTimeout(schoolTimer)
  if (hidden && !browse && !offset) {
    input.setCustomValidity('Select an institution from the search results.')
    hidden.value = ''
    school.querySelector('#schoolSelected').textContent = ''
  }
  if (!browse && q.length < 2) {
    box.textContent = ''
    return
  }
  if (!offset) box.textContent = 'Searching…'
  else box.querySelector('[data-more-schools]').textContent = 'Loading…'
  schoolTimer = setTimeout(
    async () => {
      try {
        const params = new URLSearchParams({ details: '1', offset, q, group, browse: browse ? '1' : '0' })
        const { rows, total } = await api('institutions?' + params)
        if (seq !== schoolSeq || !input.isConnected) return
        if (!offset)
          box.innerHTML = rows.length
            ? `<small>${total.toLocaleString('en-IN')} ${total === 1 ? 'match' : 'matches'}</small>`
            : '<p>No matches. Try All institutions, a shorter name, district or AISHE code.</p>'
        box.querySelector('[data-more-schools]')?.remove()
        for (const info of rows) {
          const choice = document.createElement('button')
          choice.type = 'button'
          choice.innerHTML = `<strong>${esc(info.name)}</strong><small>${esc(campusLine(info))}</small><small>${esc([info.institutionType, info.management].filter(Boolean).join(' · '))}</small>`
          choice.addEventListener('click', () => {
            schoolSeq++
            box.textContent = ''
            const selected = school.querySelector('#schoolSelected')
            if (hidden) {
              input.value = info.name
              hidden.value = info.code
              selected.textContent = campusLine(info)
              input.setCustomValidity('')
              input.focus()
            } else {
              selected.innerHTML = campusFacts(info, true)
              school.querySelector('#campusCopyStatus').textContent = ''
              input.value = ''
              school.querySelector('details').open = false
              selected.querySelector('button').focus()
            }
          })
          box.append(choice)
        }
        const next = offset + rows.length
        if (next < total)
          box.insertAdjacentHTML(
            'beforeend',
            `<button type="button" class="soft" data-more-schools="${next}">Show more colleges (${next} of ${total})</button>`,
          )
        if (offset) box.querySelectorAll('button')[offset]?.focus()
      } catch {
        if (seq === schoolSeq) box.textContent = 'Search unavailable. Edit your search to retry.'
      }
    },
    offset ? 0 : 180,
  )
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-more-schools], [data-browse-colleges]')
  if (!button) return
  const school = button.closest('.school')
  const input = school.querySelector('[name=collegeSearch]')
  if (button.hasAttribute('data-browse-colleges')) {
    school.querySelector('[data-college-group]').value = ''
    if (!school.querySelector('[name=college]')?.value) input.value = ''
    lookup(input, 0, true)
  } else lookup(input, Number(button.dataset.moreSchools), school.dataset.browse === 'true')
})
// Public visitors can compare and record external roles without a server account.
// Only read links and role details from the current source-checked dashboard.
const browserKey = 'skillbridge.public.v1'
function browserPreferences(catalogue) {
  let data
  try {
    data = JSON.parse(localStorage.getItem(browserKey))
  } catch {}
  const valid = key => typeof key === 'string' && /^ext-[a-f0-9]{24}$/.test(key)
  const entries = key => Array.isArray(data?.[key]) ? data[key] : []
  return {
    skills: catalogue.filter(s => entries('skills').includes(s)),
    externalSaved: [...new Set(entries('externalSaved').filter(valid))],
    externalLog: entries('externalLog').filter(x => valid(x?.key) && Number.isFinite(Date.parse(x.at))
      && typeof x.title === 'string' && typeof x.company === 'string')
      .map(({key, title, company, at}) => ({key, title, company, at})),
  }
}
function browserMatches(posts, skills) {
  for (const p of posts) {
    delete p.percent
    delete p.matched
    delete p.missing
    if (!skills.length || !p.skills.length) continue
    p.matched = p.skills.filter(s => skills.includes(s))
    p.missing = p.skills.filter(s => !skills.includes(s))
    p.percent = Math.round(p.matched.length * 100 / p.skills.length)
  }
}
function browserAction(action, id, skills) {
  const next = browserPreferences(D.skills)
  const p = findPost(id)
  if (action === 'skills') {
    next.skills = D.skills.filter(s => skills.includes(s))
    filter.sort = next.skills.length ? 'Best match' : 'Featured'
  } else if (action === 'removeLog') {
    next.externalLog = next.externalLog.filter(x => x.key !== id)
  } else if (action === 'save') {
    next.externalSaved = next.externalSaved.includes(id)
      ? next.externalSaved.filter(key => key !== id) : [...next.externalSaved, id]
  } else if (action === 'log') {
    if (!p?.url || !p.listed || D.checksOutdated || !(Date.parse(p.availability?.expiresAt) > checkNow()))
      throw Error('Refresh the listings before recording this application.')
    if (!next.externalLog.some(x => x.key === id))
      next.externalLog.push({key: id, title: p.title, company: p.company, at: new Date().toISOString()})
  } else return
  try {
    localStorage.setItem(browserKey, JSON.stringify(next))
  } catch {
    throw Error('Unable to save on this browser. Check your storage settings.')
  }
  U = next
  browserMatches(D.posts, U.skills)
  dialog.close()
  if (action === 'log') go('applications')
  else render(true)
  toast(action === 'removeLog' || (action === 'save' && !next.externalSaved.includes(id))
    ? 'Removed from this browser' : 'Saved in this browser only')
}
const savedByUser = (p) => (p.url ? U?.externalSaved?.includes(p._id) : U?.saved?.includes(p._id))
const externalLink = (p, label) =>
  `<a class="primary external" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${ic('external-link')}</a>`
function employerStep(p, includeLink = true) {
  const resumeHelp = p.url.startsWith('https://jobs.smartrecruiters.com/')
    ? `<section class="placeHelp" aria-labelledby="resumeHeading">
      <h3 id="resumeHeading">${ic('file-text')} Where to upload your resume</h3>
      <p><strong>Easy Apply (top)</strong> — Drop your resume or CV here to fill in the form automatically. Skip this step if you prefer to type your details.</p>
      <p><strong>Resume (bottom)</strong> — Check for your file name, for example <strong>My_Resume.pdf</strong>. If it’s missing, attach your resume here before submitting.</p>
    </section>`
    : ''
  const warning = viaPortal(p)
    ? `<div class="portalNotice" role="note">
        ${ic('info')}
        <div><strong>AICTE National Internship Portal</strong>
          <span>Check the eligibility criteria, deadline and stipend on the portal.</span>
          <strong>Never pay to apply.</strong>
        </div>
      </div>`
    : ''
  return `${warning}${institutionField('', true)}<section class="placeHelp" aria-labelledby="placeHeading">
    <h3 id="placeHeading">${ic('map-pin')} Your current location</h3>
    <p>If ${esc(p.company)} asks for your current location, enter the city where you live. Select the correct country from their suggestions if available.</p>
    <label for="currentPlace">Find your city or country</label>
    <div class="placeControls"><input type="search" id="currentPlace" maxlength="120" placeholder="e.g. Ghaziabad" autocomplete="off" aria-describedby="placePrivacy" aria-controls="placeChoices">
    ${btn('copy-place', 'Copy', 'soft')}</div>
    <small id="placeStatus" role="status"></small>
    <div id="placeChoices"></div>
    <small id="placePrivacy">Optional. Search stays in this tab. Copy and paste the location yourself on the employer’s form.</small>
    <small>Places from <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small>
  </section>${resumeHelp}${includeLink ? externalLink(p, viaPortal(p) ? 'View & apply on AICTE portal' : 'View & apply on employer site') : ''}`
}
function employerPage(id) {
  const p = findPost(id) || U?.externalLog?.find((item) => item.key === id)
  if (!p || !(p.url || p.sourceUrl)) return
  modal(
    destination(p),
    `<div class="stack">${jobName(p)}
    ${locationLabel(p) ? `<p>Job location · ${esc(locationLabel(p))}</p>` : ''}
    ${sourceFacts(p)}${D.publicOnly ? '<p>Finish your application on the original site. SkillBridge does not submit or track it.</p>' : ''}${employerStep({ ...p, url: p.url || p.sourceUrl })}</div>`,
  )
}
let placeDirectory
function places() {
  // The browser downloads the same static file for every user. Never send typed text.
  if (!placeDirectory)
    placeDirectory = fetch('/places.json')
      .then((r) => {
        if (!r.ok) throw Error('Location directory unavailable')
        return r.json()
      })
      .then((labels) => labels.map((label) => ({ label, key: normalize(label) })))
      .catch((err) => {
        placeDirectory = undefined
        throw err
      })
  return placeDirectory
}
function suggestPlaces(directory, value) {
  const term = normalize(value)
  if (term.length < 2) return []
  const country = directory.find(({ label, key }) => key === term && !label.includes(','))
  if (country) {
    const group = [country.label]
    for (const { label } of directory) {
      if (label.endsWith(', ' + country.label)) group.push(label)
      if (group.length >= 6) break
    }
    return group
  }
  const words = term.split(' ')
  const starts = [],
    others = []
  for (const { key, label } of directory) {
    if (key === term) starts.unshift(label)
    else if (key.startsWith(term)) starts.push(label)
    else if (others.length < 6 && words.every((w) => key.includes(w))) others.push(label)
    if (starts.length >= 6) break
  }
  return [...starts, ...others].slice(0, 6)
}
async function searchPlace(input) {
  const value = input.value
  const status = $('#placeStatus'),
    choices = $('#placeChoices')
  choices.replaceChildren()
  if (value.trim().length < 2) {
    status.textContent = value.trim() ? 'Type at least two letters.' : ''
    return
  }
  status.textContent = 'Finding locations…'
  try {
    const matches = suggestPlaces(await places(), value)
    if (!input.isConnected || input.value !== value) return
    choices.innerHTML = matches.map((label) => btn('pick-place', esc(label), 'link', esc(label))).join('')
    status.textContent = matches.length
      ? 'Choose a location below or keep typing.'
      : 'No suggestion found. You can still copy your own location.'
  } catch {
    if (input.value === value)
      status.textContent = 'Suggestions unavailable. Type and copy your location manually.'
  }
}
async function copyPlace() {
  const input = $('#currentPlace'),
    status = $('#placeStatus')
  const value = input.value.trim()
  if (!value) {
    input.focus()
    status.textContent = 'Enter your city or country first.'
    return
  }
  try {
    await navigator.clipboard.writeText(value)
    status.textContent = 'Copied. Paste on the employer’s form and choose the matching suggestion.'
  } catch {
    input.focus()
    input.select()
    status.textContent = 'Text selected. Use Copy on your device, then paste on the employer’s form.'
  }
}
function auth(register = false) {
  modal(
    register ? 'Create student account' : 'Sign in to SkillBridge',
    form(
      register ? 'register' : 'login',
      (register ? '<p>Your profile and assessment are saved to your account. Applying through SkillBridge shares your details with the posting recruiter. External sites handle their own applications.</p>' + field('name', 'Full name') + institutionField() : '') +
        field('email', 'Email', '', 'email', 'autocomplete="email"') +
        field(
          'password',
          register ? 'Password (8+ characters)' : 'Password',
          '',
          'password',
          register ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"',
        ),
      register ? 'Create account' : 'Sign in',
    ) +
      (D.demo ? '<p>Isolated demo · Use a fictional account from the README.</p>' : '') +
      `<div class="center">${register ? btn('login', 'Already registered? Sign in', 'link') : btn('register', 'New student? Create an account', 'link')}</div>`,
  )
}
function usesDashboard() {
  return (D.publicOnly || !U || U.role === 'student') && new URLSearchParams(location.search).get('view') !== 'classic'
}
function header() {
  const nav =
    U?.role === 'recruiter'
      ? [
          ['posts', 'briefcase-business', 'Postings'],
          ['applicants', 'users', 'Applicants'],
          ['learning', 'book-open', 'Learning'],
        ]
      : U?.role === 'officer'
        ? [['overview', 'chart-column', 'Overview']]
        : [
            ['explore', 'compass', 'Explore'],
            ['applications', 'files', 'My applications'],
            ['saved', 'bookmark', 'Saved'],
            ['learning', 'book-open', 'Build Skills'],
          ]
  page = location.hash.slice(1) || nav[0][0]
  if (
    !nav.some(([p]) => p === page) &&
    !(['profile', 'edit-profile', 'assessment'].includes(page) && U?.role === 'student')
  )
    page = nav[0][0]
  dashboardMode = usesDashboard()
  document.body.classList.toggle('dashboardMode', dashboardMode)
  if (dashboardMode && U?.role === 'student')
    nav.push(['assessment', 'clipboard-check', 'Assessment'], ['profile', 'user-round', 'My profile'])
  if (page !== 'explore' || comparisonOwner !== U?._id) comparison = null
  comparisonOwner = U?._id
  if (comparison) comparison = comparison.filter((id) => discoverable(findPost(id)))
  $('#bar').innerHTML = `<a class="brand" href="#${nav[0][0]}"><img src="/logo.svg" alt="">SkillBridge</a>
  <nav aria-label="Main navigation">${nav.map(([p, i, label]) => `<a href="#${p}" ${p === page ? 'aria-current="page"' : ''}>${ic(i)}${label}${dashboardMode && U && p === 'saved' ? `<span class="navTotal">${D.posts.filter(savedByUser).length}</span>` : ''}</a>`).join('')}</nav>
  <div class="actions">${
    D.publicOnly ? btn('browser-skills', ic('list-checks') + (U.skills.length ? ' My skills (' + U.skills.length + ')' : ' Add my skills'), 'primary')
    : U
      ? btn(
          'account',
          `<span class="avatar">${esc(
            U.name
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join(''),
          )}</span><span class="who">${esc(U.name)}<small>${U.role === 'officer' ? 'Placement officer' : U.role}</small></span>${ic('chevron-down')}`,
          'account',
        )
      : btn('login', 'Sign in', 'plain') + btn('register', 'Register ' + ic('arrow-up-right'), 'primary')
  }</div>`
  $('#demoFlag').hidden = !D.demo
  document.title =
    (nav.find(([p]) => p === page)?.[2] ||
      { assessment: 'Skill assessment', 'edit-profile': 'Edit profile' }[page] ||
      'My profile') + ' · SkillBridge'
}
function logo(p) {
  return `<span class="logo avatar color${p.company.charCodeAt(0) % 6}">${esc(
    p.company
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase(),
  )}</span>`
}
const jobName = (p) =>
  `<div class="jobName">${logo(p)}<div><h3>${esc(p.title)}</h3><div class="company">${esc(p.company)}</div></div></div>`
const meta = (p) =>
  `<div class="meta"><span>${ic('briefcase-business')}${esc(p.type)}</span><span>${ic('map-pin')}${[locationLabel(p), p.mode || 'Work mode not specified'].filter(Boolean).map(esc).join(' · ')}</span><span>${ic('calendar-days')}${p.deadline ? 'Apply by ' + date(p.deadline) : 'Posted ' + shownDate(p.createdAt)}</span></div>`
const score = (p) =>
  p.percent == null
    ? ''
    : `<span class="score ${p.percent < 50 ? 'low' : ''}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="100" stroke-dasharray="${p.percent} 100"/></svg>${p.percent}% ${p.url ? 'overlap' : 'match'}</span>`
const tags = (p) =>
  `<div class="tags">${p.skills.map((s) => (p.matched?.includes(s) ? `<span class="good" title="Matched">${ic('check')}${s}</span>` : p.missing ? `<span class="gap" title="Missing">${ic('plus')}${s}</span>` : `<span>${s}</span>`)).join('')}</div>`
function saveControl(p) {
  const saved = savedByUser(p)
  return `<button type="button" class="icon ${saved ? 'marked' : ''}" data-act="save" data-id="${p._id}" aria-label="${saved ? 'Unsave' : 'Save'} ${esc(p.title)}" aria-pressed="${!!saved}">${ic('bookmark')}</button>`
}
// Only keep comparison IDs in this tab and discard them when the user changes.
let comparison = null,
  comparisonOwner
function comparisonBar() {
  if (!comparison) return ''
  const count = comparison.length
  return `<div class="compareBar">
    <div class="chosenRoles" aria-live="polite">${
      count
        ? comparison
            .map((id) => {
              const p = findPost(id)
              return `<button type="button" class="choice" data-act="drop-comparison" data-id="${id}" title="${esc(p.title)}" aria-label="Remove ${esc(p.title)}">${esc(p.company)} ${ic('x')}</button>`
            })
            .join('')
        : 'Select two or three roles below.'
    }</div>
    <div class="actions">
      <button type="button" class="primary" data-act="compare-now" ${count < 2 ? 'disabled' : ''}>Compare (${count}/3)</button>
      ${btn('compare-mode', 'Cancel', 'plain')}
    </div>
  </div>`
}
function updateComparison() {
  $('#comparison').innerHTML = comparisonBar()
  for (const input of main.querySelectorAll('.comparePick')) {
    input.checked = comparison.includes(input.value)
    input.disabled = comparison.length === 3 && !input.checked
  }
  icons()
}
function compareJobs() {
  if (!comparison || comparison.length < 2) return
  const roles = comparison.map(findPost)
  const row = (label, cell) =>
    `<tr><th scope="row">${label}</th>${roles.map((p) => `<td>${cell(p)}</td>`).join('')}</tr>`
  modal(
    'Compare opportunities',
    `<p class="compareHint">Swipe across to see each role.</p><div class="compareScroll" tabindex="0" role="region" aria-label="Opportunity comparison"><table class="compareTable">
  <thead><tr><th scope="col">Role</th>${roles.map((p) => `<th scope="col">${logo(p)}<strong>${esc(p.title)}</strong><small>${esc(p.company)}</small></th>`).join('')}</tr></thead>
  <tbody>${row('Type', (p) => esc(p.type))}
    ${row('Location', (p) => esc(locationLabel(p) || 'Not specified'))}
    ${row('Work mode', (p) => esc(p.mode || 'Not specified'))}
    ${U?.skills?.length ? row('Skill fit', (p) => score(p) || 'Unavailable') : ''}
    ${row('Skills', (p) => (p.skills.length ? tags(p) : 'Check listing'))}
    ${U?.skills?.length ? row('Missing', (p) => (p.missing ? p.missing.map(esc).join(', ') || 'None' : 'Unavailable')) : ''}
    ${row('Availability', (p) => sourceFacts(p, true) || 'Seat count unavailable')}
    ${row('Deadline', (p) => (p.deadline ? date(p.deadline) : p.url ? 'Check employer site' : 'Not specified'))}
    ${row('Application', (p) => (application(p._id) ? badge(application(p._id).status) : p.url ? destination(p) : 'SkillBridge'))}
    ${row('Details', (p) => btn('compare-details', 'View role ' + ic('arrow-right'), 'soft', p._id))}
  </tbody></table></div>
  <p class="comparisonNote">Employer skill tags are estimates. Check the original listing for full requirements.</p>`,
  )
}
const checkTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
})
function checkNow() {
  return Date.now() + (D?.clockOffset || 0)
}
function sourceFacts(p, compact = false) {
  const url = p.url || p.sourceUrl
  if (!url) return compact ? '' : '<small>Seat count unavailable. Check with the recruiter.</small>'
  const a = p.availability?.url === url ? p.availability : null
  const time = Date.parse(a?.checkedAt)
  const now = checkNow()
  const checked = Number.isFinite(time) && time <= now
  const until = Math.min(Date.parse(a?.expiresAt), p.deadline ? Date.parse(p.deadline) : Infinity)
  const current = checked && !D?.checksOutdated && now < until && !p.closed && !p.unconfirmed
  const reported = current && viaPortal(p) && a.evidence === 'portal' && a.status === 'open'
  const count =
    reported &&
    Number.isSafeInteger(a.advertisedOpenings) &&
    a.advertisedOpenings > 0 &&
    a.advertisedOpenings <= 100
      ? a.advertisedOpenings
      : null
  const data = `data-evidence="${esc(p._id || '')}"${current ? ' data-until="' + until + '"' : ''}`
  const seats = count
    ? `${count} advertised ${count === 1 ? 'opening' : 'openings'}`
    : 'Seat count unavailable'
  const status = reported ? 'Open at last check' : 'Status unknown'
  if (compact)
    return `<small class="sourceSummary${reported ? ' reported' : ''}" ${data}>${seats} · ${reported ? 'AICTE · ' + status : 'Check source'}</small>`
  const note = D?.checksOutdated
    ? 'Refresh listings to check again.'
    : a?.evidence === 'failed'
      ? 'The latest check failed.'
      : reported
        ? 'Remaining seats are unknown. Availability can change between checks.'
        : current && a.evidence === 'page'
          ? 'The page was found. Confirm availability with the employer.'
          : 'A new check is needed.'
  const source = a?.source || destination(p)
  const stamp = checked
    ? `<time datetime="${esc(a.checkedAt)}">${checkTime.format(time)} IST</time>`
    : 'Unavailable'
  return `<section class="sourceFacts${reported ? ' reported' : ''}" aria-label="Source availability" ${data}>
    <div><strong>${seats}</strong><span>${status}</span></div>
    <small>${note}</small>
    <a href="${esc(url)}" rel="noopener noreferrer" target="_blank">Check source · ${esc(source)} ↗</a>
    <small>${reported ? 'Last checked' : 'Last successful check'} · ${stamp}</small>
  </section>`
}
// A tab may outlive both the evidence window and the server's snapshot.
// Replace only the evidence, preserving form fields and assessment timers.
function expireEvidence() {
  if (!D?.posts) return
  for (const node of document.querySelectorAll('[data-until]')) {
    if (!D.checksOutdated && checkNow() < Number(node.dataset.until)) continue
    const p = findPost(node.dataset.evidence)
    if (p) node.outerHTML = sourceFacts(p, node.classList.contains('sourceSummary'))
  }
}
function refreshIdleExplore() {
  if (page !== 'explore' || !D?.newSnapshot || busy || dialog.open || main.querySelector('form:focus-within'))
    return
  D.newSnapshot = false
  return load(undefined, true)
}
async function checkRevision() {
  const state = D
  if (!state?.revision || !state.posts || document.hidden) return
  if (state.checksOutdated && state.newSnapshot) return refreshIdleExplore()
  try {
    const result = await api('feed-revision')
    if (result.revision === state.revision && !state.checksOutdated) return
    state.newSnapshot = true
  } catch {
    // An unreachable server cannot confirm the cached evidence.
  }
  if (state !== D) return
  state.checksOutdated = true
  expireEvidence()
  const note = $('.feedNote')
  if (note) note.innerHTML = 'Availability needs confirmation. ' + btn('refresh', 'Refresh listings', 'link')
  if (state.newSnapshot) return refreshIdleExplore()
}
if (typeof setInterval === 'function') {
  setInterval(expireEvidence, 1000)
  setInterval(() => {
    if (D?.feedState === 'starting' || D?.feedState === 'checking') checkRevision()
  }, 5000)
  setInterval(checkRevision, 60000)
  document.addEventListener('visibilitychange', () => {
    expireEvidence()
    checkRevision()
  })
}

function opportunityTable(posts) {
  const showMatch = !!U?.skills?.length
  const rows = posts
    .map((p) => {
      const status = application(p._id)?.status
      const timing = p.deadline
        ? `<span class="due">Apply by</span>${date(p.deadline)}`
        : `<span class="posted">Posted </span>${shownDate(p.createdAt)}`
      return `<tr data-act="details" data-id="${p._id}">
      <th scope="row"><div class="tableRole">
        ${comparison ? `<input type="checkbox" class="comparePick" value="${p._id}" aria-label="Compare ${esc(p.title)} at ${esc(p.company)}" ${comparison.includes(p._id) ? 'checked' : comparison.length === 3 ? 'disabled' : ''}>` : logo(p)}<div>
        ${btn('details', esc(p.title), 'tableTitle', p._id)}
        <span>${esc(p.company)}</span>${sourceFacts(p, true)}</div></div></th>
      <td><span class="roleType ${p.type === 'Internship' ? 'internship' : ''}">${esc(p.type)}</span></td>
      <td class="tablePlace">${esc(locationLabel(p))}<small>${esc(p.mode || 'Work mode not specified')}</small></td>
      <td class="tableTiming${showMatch ? ' withScore' : ''}">${status ? badge(status) : showMatch && p.percent != null ? score(p) : timing}</td>
      <td><div class="rowActions">${saveControl(p)}
        <button type="button" class="icon" data-act="details" data-id="${p._id}" aria-label="View ${esc(p.title)}">${ic('chevron-right')}</button>
      </div></td>
    </tr>`
    })
    .join('')
  return `<table class="opportunityTable" aria-labelledby="count">
    <thead><tr><th scope="col">Role &amp; company</th><th scope="col">Type</th>
    <th scope="col">Location</th><th scope="col">${showMatch ? 'Match / updates' : 'Posted / due'}</th><th scope="col">Actions</th></tr></thead>
    <tbody>${rows}</tbody></table>`
}
function card(p) {
  const a = application(p._id)
  const location = [locationLabel(p), p.mode || 'Work mode not specified']
    .filter(Boolean)
    .map(esc)
    .join(' · ')
  return `<article class="panel card listing">
    <div class="listingTop">${logo(p)}
      <div class="roleName">
        <div class="employerName">${esc(p.company)} <span class="roleType ${p.type === 'Internship' ? 'internship' : ''}">${esc(p.type)}</span></div>
        <h3>${btn('details', esc(p.title), 'roleTitle', p._id)}</h3>
      </div>
      ${saveControl(p)}
    </div>
    <div class="meta"><span>${ic('map-pin')}${location}</span><span>${ic('calendar-days')}${p.deadline ? 'Apply by ' + date(p.deadline) : 'Posted ' + shownDate(p.createdAt)}</span>${score(p)}${!p.url && !p.open && !p.unconfirmed ? badge('Closed') : a ? badge(a.status) : ''}</div>
    ${sourceFacts(p, true)}
    <div class="between foot">
      <div class="listingSkills">${p.skills.length ? tags({ ...p, skills: p.skills.slice(0, 4) }) + (p.skills.length > 4 ? '<small class="extra">+' + (p.skills.length - 4) + ' more</small>' : '') : '<small>See employer requirements</small>'}</div>
      <div class="actions">${p.url || p.sourceUrl ? btn('employer', destination(p) + ' ' + ic('arrow-up-right'), 'source', p._id) : ''}${btn('details', 'View details ' + ic('arrow-right'), 'link', p._id)}</div>
    </div>
  </article>`
}
function jobContent(id, inline = false) {
  const p = findPost(id),
    a = application(id),
    tracked = U?.externalLog?.some((x) => x.key === id)
  const lessons = (p.missing || []).map((s) => D.resources.find((r) => r.skill === s)).filter(Boolean)
  const matched = p.percent != null
  const intro = sourceFacts(p) + (p.sourceUrl ? btn('employer', 'Original listing', 'link', p._id) : '')
  const skillSection = p.skills.length
    ? `<h3>${p.url ? 'Skills mentioned' : 'Required skills'}</h3>${tags(p)}
    ${
      matched
        ? `<div class="between"><strong>${p.url ? 'Estimated overlap' : 'Your match'}</strong>${score(p)}</div>
    <div>Matched · ${p.matched.join(', ') || 'None'}<br>Missing · ${p.missing.join(', ') || 'None'}</div>`
        : D.publicOnly
          ? btn('browser-skills', 'Add skills to see your match', 'soft')
          : btn(
              U ? 'edit-profile' : 'login',
              U ? 'Add skills to see your match' : 'Sign in for your match',
              'soft',
            )
    }
    <p>${p.url ? 'Tags come from keywords and may include optional skills. Check the original listing for requirements.' : 'Based on self-reported profile skills. You can apply with a partial match.'}</p>`
    : ''
  const track = U
      ? tracked
        ? '<p>Recorded in My applications.</p>'
        : btn(
            'log',
            viaPortal(p) ? 'I applied on the AICTE portal' : 'I applied on the employer site',
            'soft',
            id,
          )
      : btn('login', 'Sign in to track this role', 'link')
  const apply = p.url
    ? btn('employer', 'View & apply ' + ic('arrow-up-right'), 'primary', id)
    : a
      ? timeline(a)
      : p.open
        ? btn('apply', U ? 'Apply now' : 'Sign in to apply', 'primary', id)
        : p.unconfirmed
          ? 'Source confirmation required'
          : badge('Closed')
  const education =
    !p.url && U && !a && p.open
      ? `<section class="collegeHelp"><h3>Your education</h3>${campusFacts(U.institution) || esc(U.college)}${btn('edit-profile', 'Edit profile', 'link')}</section><p>Applying shares your name, email, education, portfolio, skills and assessment results with the posting recruiter.</p>`
      : ''
  const notice = viaPortal(p)
    ? '<p>Apply through AICTE. SkillBridge does not send your profile.</p>'
    : `<p>Apply on ${esc(p.company)}’s site. Check eligibility and deadlines there. SkillBridge does not send your profile.</p>`
  const skills =
    skillSection + (lessons.length ? '<h3>Recommended learning</h3>' + lessons.map(lesson).join('') : '')
  const description = `<p class="pre">${esc(p.description || 'Read the full description on the original listing.')}</p>`
  if (!inline && dashboardMode) {
    return `<div class="stack drawerBody">
      <div class="drawerRole">${jobName(p)}${meta(p)}</div>
      ${intro}
      <h3>About the role</h3>${description}
      ${skills}${education}
      ${p.url ? notice + employerStep(p, false) + track : a || !p.open ? apply : ''}
      <div class="drawerActions">${saveControl(p)}
        ${p.url ? externalLink(p, viaPortal(p) ? 'Apply on AICTE portal' : 'Apply on employer site') : !a && p.open ? apply : ''}
      </div>
    </div>`
  }
  if (!inline)
    return `<div class="stack">${jobName(p)}${meta(p)}${intro}${description}${skills}${education}
    ${p.url ? notice + employerStep(p) + track : apply}</div>`
  const sections = [
    ['overview', 'Overview', 'file-text', `${intro}<h3>About the role</h3>${description}`],
    ...(skills ? [['skills', 'Skills', 'layers', skills]] : []),
    ['application', 'Application', 'send', p.url ? notice + track : education + apply],
  ]
  if (!sections.some(([key]) => key === previewSection)) previewSection = 'overview'
  return `<div class="previewHeader">
    <div class="between">${logo(p)}<div class="actions">
      ${btn('expand-role', ic('maximize-2') + ' Full details', 'soft', id)}
      ${p.url ? apply : btn('role-section', a ? 'View status' : 'Application', 'primary', 'application')}
    </div></div>
    <h2>${esc(p.title)}</h2><strong>${esc(p.company)}</strong>${meta(p)}
  </div>
  <div class="previewTabs" role="group" aria-label="Job information">
    ${sections.map(([key, label, icon]) => `<button type="button" data-act="role-section" data-id="${key}" aria-pressed="${key === previewSection}" aria-controls="pane-${key}">${ic(icon)}${label}${key === 'skills' && matched ? ' · ' + p.percent + '%' : ''}</button>`).join('')}
  </div>
  ${sections.map(([key, label, icon, body]) => `<section id="pane-${key}" class="previewBody stack" aria-label="${label}" ${key === previewSection ? '' : 'hidden'}>${body}</section>`).join('')}`
}
function details(id, comparing = false) {
  const ids = comparing ? comparison : resultIds
  const step = comparing ? 'compare-details' : 'details'
  modal('Opportunity details', jobContent(id))
  if (comparing)
    dialog
      .querySelector('.drawerBody')
      .insertAdjacentHTML(
        'afterbegin',
        btn('compare-now', ic('arrow-left') + ' Back to comparison', 'link returnCompare'),
      )
  if (dashboardMode && page === 'explore' && ids.includes(id)) {
    const index = ids.indexOf(id)
    dialog.querySelector('.modalHead h2').insertAdjacentHTML(
      'afterend',
      `<div class="drawerStepper">
      <button class="icon" data-act="${step}" data-id="${ids[index - 1] || ''}" aria-label="Previous job" ${index === 0 ? 'disabled' : ''}>${ic('chevron-left')}</button>
      <span>${index + 1} / ${ids.length}</span>
      <button class="icon" data-act="${step}" data-id="${ids[index + 1] || ''}" aria-label="Next job" ${index === ids.length - 1 ? 'disabled' : ''}>${ic('chevron-right')}</button>
    </div>`,
    )
    icons()
  }
}
function previewRole(id) {
  const panel = $('#preview')
  if (!panel) return
  previewId = id
  for (const button of main.querySelectorAll('#list .roleTitle')) {
    if (button.dataset.id === id) button.setAttribute('aria-current', 'true')
    else button.removeAttribute('aria-current')
  }
  if (!id) {
    panel.innerHTML = ''
    return
  }
  const index = resultIds.indexOf(id)
  panel.innerHTML =
    `<div class="previewNav">
    <span>${ic('briefcase-business')} Job details <small>${index + 1} of ${resultIds.length}</small></span>
    <div class="actions">
      <button type="button" class="icon" data-act="step-role" data-id="-1" aria-label="Previous job" title="Previous job" ${index === 0 ? 'disabled' : ''}>${ic('chevron-left')}</button>
      <button type="button" class="icon" data-act="step-role" data-id="1" aria-label="Next job" title="Next job" ${index === resultIds.length - 1 ? 'disabled' : ''}>${ic('chevron-right')}</button>
    </div>
  </div>` + jobContent(id, true)
  panel.scrollTop = 0
}
function externalHistory() {
  return [...(U?.externalLog || [])]
    .reverse()
    .map(
      (p) => `<article class="panel stack"><div class="between">${jobName(p)}${badge('Self-reported')}</div>
  <p>Recorded on ${shownDate(p.at)} · Check your status with the employer.</p><div class="between foot">${findPost(p.key) || p.url ? btn('employer', destination(findPost(p.key) || p), 'primary', p.key) : '<span>Listing unavailable</span>'}${btn('removeLog', 'Remove record', 'link', p.key)}</div></article>`,
    )
    .join('')
}
const checkGroup = (title, key, items) =>
  `<fieldset><legend>${title}</legend>${items.map((s) => `<label class="check"><input type="checkbox" name="${key}" value="${esc(s)}" ${filter[key]?.includes(s) ? 'checked' : ''}><span>${esc(s)}</span><small class="optionCount"></small></label>`).join('')}</fieldset>`
function exploreShortcuts() {
  const chips = [
    ['intern', 'Internships', 'graduation-cap', D.types.includes('Internship')],
    ['job', 'Entry-level jobs', 'briefcase-business', D.types.includes('Entry-level job')],
    ['remote', 'Remote', 'laptop', D.modes.includes('Remote')],
    ['direct', 'Apply on SkillBridge', 'arrow-right', D.posts.some((p) => p.open && !p.url)],
  ]
  return `<div class="exploreShortcuts" role="group" aria-label="Quick filters"><span>Quick filters</span>${chips
    .filter(([, , , show]) => show)
    .map(([id, name, icon]) =>
      dashboardMode
        ? `<button type="button" data-act="quickFilter" data-id="${id}" aria-pressed="false">
           <span class="statIcon">${ic(icon)}</span>
           <span class="statText">${name}<small></small></span>${ic('arrow-up-right')}
         </button>`
        : `<button type="button" data-act="quickFilter" data-id="${id}" aria-pressed="false">${ic(icon)} ${name}${id === 'direct' ? '' : '<small></small>'}</button>`,
    )
    .join('')}</div>`
}
function quickFilterActive(id) {
  if (id === 'intern') return (filter.type || []).includes('Internship')
  if (id === 'job') return (filter.type || []).includes('Entry-level job')
  if (id === 'remote') return (filter.mode || []).includes('Remote')
  return id === 'direct' && filter.source === 'SkillBridge'
}
function explore(keepLimit = false) {
  if (!U?.skills?.length) delete filter.min
  const switchLayout = btn(
    'layout',
    dashboardMode ? ic('columns-2') + ' Classic view' : ic('arrow-left') + ' Back to dashboard',
    'layoutSwitch',
  )
  main.innerHTML = `<div class="dashboardTop"><h1>${dashboardMode ? 'Opportunity dashboard' : 'Classic view'}</h1>${switchLayout}</div>
  <section class="jobSearch" aria-label="Find opportunities">
  <form class="search" id="search" role="search">
    <label>${ic('search')}<input type="search" name="query" aria-label="Search opportunities by role, company, skill, city or country" placeholder="Role, company or skill" value="${esc(filter.query)}"></label>
    <label>${ic('map-pin')}<input type="search" id="heroPlace" data-place="explore" list="exploreLocations" aria-label="Search by city or country" placeholder="City or country" autocomplete="off" value="${esc(filter.city)}"></label>
    <button class="primary">Search</button>
  </form>
  <div class="filterBar">${exploreShortcuts()}
    <button type="button" data-act="filters" class="filterToggle" aria-expanded="false" aria-controls="filterTray">${ic('sliders-horizontal')} All filters ${ic('chevron-down')}</button>
    ${btn('reset', 'Clear all', 'link clearBoard')}
  </div></section>
  <aside id="filterTray"><form class="panel stack" id="filters"><div class="between filterTrayHead"><h2>All filters</h2>${btn('filters', ic('x') + ' Close', 'soft')}</div><div class="multiplePlaces">
  ${locationSearch('explore', D.posts.filter(discoverable), filter.city)}
  <div id="chosenCities">${(filter.cities || []).map((name, i) => `<button type="button" class="soft" data-act="remove-city" data-id="${i}" aria-label="Remove ${esc(name)}">${esc(name)} ×</button>`).join('')}</div>
  <button type="button" class="link" id="addCity" data-act="add-city">+ Add another location</button></div>
  ${checkGroup('Opportunity type', 'type', D.types)}${checkGroup('Work mode', 'mode', D.posts.some((p) => discoverable(p) && !p.mode) || filter.mode?.includes(unknownMode) ? [...D.modes, unknownMode] : D.modes)}
  
  ${U?.skills.length ? `<fieldset><legend>Minimum match</legend><select name="min" aria-label="Minimum match" aria-describedby="matchHint">${matchLevels.map((n) => `<option value="${n}" ${n === (Number.parseInt(filter.min, 10) || 0) ? 'selected' : ''}>${thresholdName(n)}</option>`).join('')}</select><small id="matchHint">Based on your profile skills. Counts include your other filters.</small></fieldset>` : ''}
  ${D.posts.some((p) => discoverable(p) && (viaPortal(p) || !p.url)) ? `<fieldset><legend>Apply through</legend><select name="source" aria-label="Apply through">${opts(['All sources', ...['Employer site', 'AICTE portal', 'SkillBridge'].filter((name) => D.posts.some((p) => discoverable(p) && (p.url ? destination(p) : 'SkillBridge') === name))], filter.source)}</select></fieldset>` : ''}
  <fieldset><legend>Skill</legend><select name="skill" aria-label="Required skill">${opts(['All skills', ...D.skills], filter.skill)}</select></fieldset>
  <button class="primary" type="submit" id="applyFilters">Apply filters</button></form></aside>
  <section class="board" aria-labelledby="count"><div id="activeFilters" role="group" aria-label="Active filters"></div><div class="between results"><h2 id="count" tabindex="-1" aria-live="polite"></h2><div class="actions">${dashboardMode ? `<button type="button" class="compareToggle" data-act="compare-mode" aria-pressed="${!!comparison}">${ic('columns-2')} Compare</button>` : ''}<label class="sort">${ic('arrow-down-up')}<select aria-label="Sort results" id="sort">${opts(U?.skills.length ? ['Best match', 'Featured', 'Newest', 'Deadline'] : ['Featured', 'Newest', 'Deadline'], filter.sort)}</select></label>
  <div class="viewSwitch" role="group" aria-label="Results layout">${['split', 'list', 'grid']
    .map((mode) => {
      const label = { split: 'Split view', list: 'List view', grid: 'Grid view' }[mode]
      return `<button type="button" data-act="view" data-id="${mode}" title="${label}" aria-label="${label}" aria-pressed="${mode === boardView}" aria-controls="list">${ic({ split: 'columns-2', grid: 'layout-grid', list: 'list' }[mode])}</button>`
    })
    .join('')}</div></div></div>
  ${
    D.demo || (!D.posts.some((p) => p.url) && D.posts.some((p) => p.open))
      ? ''
      : `<p class="feedNote">${ic('info')} ${D.feedState === 'checking' && D.posts.length ? 'Checking more sources. Counts may change. ' : ''}${D.publicOnly ? 'Apply on the original site. No SkillBridge sign-in is needed. Check dates and eligibility there.' : D.posts.some((p) => p.url) ? 'Counts show listings. Advertised openings may already be filled. Check the source before applying.' : 'No current listings confirmed. Try again after the next refresh.'}</p>`
  }${dashboardMode ? `<div id="comparison">${comparisonBar()}</div>` : ''}<div class="jobWorkspace"><div class="stack" id="list" data-view="${dashboardMode ? 'table' : boardView}"></div>
  <section class="panel" id="preview" tabindex="0" aria-live="polite" aria-label="Selected opportunity"></section></div></section>`
  results(keepLimit)
}
const city = (p) =>
  (p.location || '')
    .split(',')[0]
    .trim()
    .replace(/^IN\s*-\s*/i, '')
    .replace(/^(?:India \(Remote\)|Remote \(India\))$/i, 'India')
    .replace(/^bangalore( - DD)?$/i, 'Bengaluru')
    .replace(/^bengaluru$/i, 'Bengaluru')
    .replace(/^pune$/i, 'Pune')
    .replace(/^pan[ -]india$/i, 'Pan India')
function locationLabel(p) {
  const parts = (p.location || '')
    .split(',')
    .map((v, index) => (index === 0 ? city(p) : v.trim()))
    .filter((v) => v && !(p.mode && /^(?:on[- ]?site|hybrid|remote)$/i.test(v)))
  if (p.country === 'India' && parts[0] === 'Pan India') {
    return parts.filter((v) => !/^india$/i.test(v)).join(', ')
  }
  if (p.country === 'India' && parts[0] === 'Pune' && /^mh$/i.test(parts[1])) parts[1] = 'Maharashtra'
  if (p.country && !parts.some((v) => v.toLowerCase() === p.country.toLowerCase())) parts.push(p.country)
  return parts.join(', ')
}
function cityOption(p) {
  const name = city(p)
  if (name === 'Pan India' && p.country === 'India') return name
  if (!name || name.toLowerCase() === p.country?.toLowerCase() || /^remote$/i.test(name))
    return p.country || ''
  return [name, p.country].filter(Boolean).join(', ')
}
function locationSuggestions(posts) {
  const countries = [...new Set(posts.map((p) => p.country).filter(Boolean))].sort()
  const cities = posts.map(cityOption).filter(Boolean)
  return [...new Set([...countries, ...cities.sort()])]
}
function locationSearch(scope, posts, value = '') {
  const list = scope + 'Locations'
  return `<div class="locationSearch"><label for="${scope}Place">${ic('map-pin')} Location</label>
    <input id="${scope}Place" data-place="${scope}" type="search" list="${list}" placeholder="City or country" autocomplete="off" value="${esc(value)}">
    <datalist id="${list}">${locationSuggestions(posts)
      .map((v) => `<option value="${esc(v)}"></option>`)
      .join('')}</datalist></div>`
}
const normalize = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/bangalore/g, 'bengaluru')
    .replace(/gurgaon/g, 'gurugram')
    .replace(/[,\s]+/g, ' ')
    .replace(/\bnew delhi (?:dl|delhi)\b/g, 'new delhi')
    .trim()
function matchesLocation(p, value) {
  const term = normalize(value)
  if (!term) return true
  if (p.country === 'India' && term.endsWith(' india')) {
    const name = normalize(city(p))
    const state = indiaCities.get(name)
    if (state && term === normalize(name + ' ' + state + ' India')) return true
  }
  return [locationLabel(p), cityOption(p), p.location].some((s) => normalize(s).includes(term))
}
// City filters include only remote posts whose location explicitly covers India.
// Never map a city/state-specific virtual post to a different region.
const indiaCities = new Map()
const indiaSuggestions = []
let loadingCities = false
function indexIndianPlaces(directory) {
  for (const { label } of directory) {
    if (!label.endsWith(', India')) continue
    indiaSuggestions.push({ label, key: normalize(label) })
    const parts = label.split(', ')
    const state = parts.length > 2 ? normalize(parts.at(-2)) : ''
    for (const key of [normalize(parts[0]), normalize(parts.slice(0, -1).join(', '))]) {
      // A city name alone may refer to places in more than one state.
      if (indiaCities.has(key) && indiaCities.get(key) !== state) indiaCities.set(key, '')
      else indiaCities.set(key, state)
    }
  }
}
function suggestRemoteCities() {
  const list = $('#exploreLocations')
  if (!list) return
  list.querySelectorAll('[data-remote-city]').forEach((option) => option.remove())
  const term = normalize(filter.city)
  if (term.length < 2 || (filter.mode?.length && !filter.mode.includes('Remote'))) return
  let added = 0
  for (const { key, label } of indiaSuggestions) {
    if (!key.startsWith(term)) continue
    const option = document.createElement('option')
    option.value = label
    option.dataset.remoteCity = 'true'
    list.append(option)
    if (++added === 12) break
  }
}
function loadIndiaCities() {
  if (indiaCities.size || loadingCities) return
  loadingCities = true
  places()
    .then((directory) => {
      indexIndianPlaces(directory)
      if (page === 'explore' && selectedCities(filter).length) results(true)
    })
    .catch(() => {
      // Without the directory, keep matching the locations already in the feed.
    })
    .finally(() => {
      loadingCities = false
    })
}
function nationwideRemote(p) {
  return (
    p.mode === 'Remote' &&
    p.country === 'India' &&
    /^(?:pan[ -]india|all cities, india|india|remote \(india\)|india \(remote\)|remote,? india|india,? remote)$/i.test(
      p.location?.trim(),
    )
  )
}
const remotePhrase = /^(?:remote|wfh|work (?:from|at) home)(?: (jobs?|internships?))?$/
function matchesRemotePhrase(p, phrase) {
  if (p.mode !== 'Remote') return false
  return !phrase[1] || p.type === (phrase[1].startsWith('job') ? 'Entry-level job' : 'Internship')
}
function indiaSearch(cities, open) {
  return cities.some((value) => {
    const key = normalize(value)
    return (
      key === 'india' ||
      key.endsWith(' india') ||
      indiaCities.has(key) ||
      open.some((p) => p.country === 'India' && normalize(city(p)) === key)
    )
  })
}
const matchLevels = [0, 25, 50, 75, 100]
const discoverable = (p) => p?.listed || p?.open
const viaPortal = (p) =>
  (p.url || p.sourceUrl || '').startsWith('https://internship.aicte-india.org/internships/')
const destination = (p) => (viaPortal(p) ? 'AICTE portal' : 'Employer site')
const unknownMode = 'Not specified'
function selectedCities(filter) {
  return [...(filter.cities || []), filter.city?.trim()].filter((v) => v && v !== 'All cities')
}
const thresholdName = (n) => (!n ? 'Any match' : n === 100 ? '100%' : n + '% and above')
function filterOpportunities(all, filter) {
  const query = normalize(filter.query)
  const remoteSearch = remotePhrase.exec(query)
  const min = Number.parseInt(filter.min, 10) || 0
  const qualifies = (p, n) => !n || (Number.isFinite(p.percent) && p.percent >= n)
  const open = all.filter(discoverable)
  const cities = selectedCities(filter)
  const includeNationwide = indiaSearch(cities, open)
  const states = new Set(
    cities.map((value) => indiaCities.get(normalize(value).replace(/ india$/, ''))).filter(Boolean),
  )
  const locations = cities.map((value) => ({ value, phrase: remotePhrase.exec(normalize(value)) }))
  const includesRemote = (p) =>
    includeNationwide &&
    (nationwideRemote(p) ||
      (p.mode === 'Remote' && p.country === 'India' && states.has(normalize(p.location))))
  const base = open.filter(
    (p) =>
      (!cities.length ||
        includesRemote(p) ||
        locations.some(({ value, phrase }) =>
          phrase ? matchesRemotePhrase(p, phrase) : matchesLocation(p, value),
        )) &&
      (!filter.skill || filter.skill === 'All skills' || p.skills.includes(filter.skill)) &&
      (!filter.source ||
        filter.source === 'All sources' ||
        filter.source === (p.url ? destination(p) : 'SkillBridge')) &&
      (remoteSearch
        ? matchesRemotePhrase(p, remoteSearch)
        : /^(?:entry.level )?jobs?$/.test(query)
          ? p.type === 'Entry-level job'
          : /^internships?$/.test(query)
            ? p.type === 'Internship'
            : !query ||
              matchesLocation(p, query) ||
              normalize(
                [p.title, p.company, p.source, locationLabel(p), p.mode, ...p.skills].join(' '),
              ).includes(query)),
  )
  const matchesType = (p) => !filter.type?.length || filter.type.includes(p.type)
  const matchesMode = (p) => !filter.mode?.length || filter.mode.includes(p.mode || unknownMode)
  const candidates = base.filter((p) => matchesType(p) && matchesMode(p))
  const options = { type: new Map(), mode: new Map() }
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1)
  for (const p of base) {
    if (!qualifies(p, min)) continue
    if (matchesType(p)) add(options.mode, p.mode || unknownMode)
    if (matchesMode(p)) add(options.type, p.type)
  }
  const posts = candidates.filter((p) => qualifies(p, min))
  const counts = matchLevels.map((n) => candidates.filter((p) => qualifies(p, n)).length)
  const best = candidates.reduce(
    (top, p) => (Number.isFinite(p.percent) ? Math.max(top, p.percent) : top),
    -1,
  )
  const anywhere = open.filter((p) => qualifies(p, min)).length
  const includedRemote = cities.length ? posts.filter(includesRemote).length : 0
  return { posts, min, counts, best, anywhere, options, includedRemote }
}
function alternatives(all, current) {
  const choices = []
  const test = (label, changes) => {
    const next = { ...current, ...changes }
    const { posts } = filterOpportunities(all, next)
    if (posts.length) choices.push({ label, next, count: posts.length })
    return posts
  }
  const locations = { city: '', cities: [] }
  const hasLocation = selectedCities(current).length > 0
  const remoteOnly = current.mode?.length === 1 && current.mode.includes('Remote')
  if (current.mode?.length && !remoteOnly) test('Any work mode', { mode: [] })
  if (hasLocation) {
    const elsewhere = test(remoteOnly ? 'Remote across all locations' : 'All locations', locations)
    const available = new Map()
    for (const p of elsewhere) {
      const name = cityOption(p)
      if (name && name !== p.country) available.set(name, (available.get(name) || 0) + 1)
    }
    for (const [name] of [...available].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
      test('Switch to ' + name, { city: name, cities: [] })
    }
  }
  if (current.type?.length) test('All opportunity types', { type: [] })
  if (current.query?.trim()) test('Clear keyword search', { query: '' })
  if (current.skill && current.skill !== 'All skills') test('All skills', { skill: '' })
  if (current.source && current.source !== 'All sources') test('All sources', { source: '' })
  if (remoteOnly && !choices.length) test('Any work mode', { mode: [] })
  if (!choices.length && current.mode?.length && hasLocation) {
    test('All locations and work modes', { ...locations, mode: [] })
    if (current.type?.length) test('All types and modes here', { type: [], mode: [] })
  }
  return choices
}
let filterChoices = []
function emptyResults({ min, counts, best, anywhere }) {
  const reset = btn('reset', 'Clear filters and search', 'link')
  if (!D.posts.some(discoverable)) {
    if (['starting', 'checking'].includes(D.feedState))
      return empty(
        'Checking original listings…',
        '<p role="status">This page will update when checks finish. The first check can take a few minutes.</p>',
      )
    return empty(
      D.feedState === 'unavailable' ? 'No listings could be confirmed' : 'No listings right now',
      (D.feedState === 'unavailable'
        ? '<p>Source checks will retry automatically. You can also <a href="https://internship.aicte-india.org/internships" target="_blank" rel="noopener noreferrer">check AICTE directly</a>.</p>'
        : '') + btn('refresh', 'Refresh listings', 'soft'),
    )
  }
  filterChoices = alternatives(D.posts, filter)
  if (
    filter.mode?.includes('Remote') ||
    remotePhrase.test(normalize(filter.query)) ||
    selectedCities(filter).some((c) => remotePhrase.test(normalize(c)))
  ) {
    const next = { mode: ['Remote'], type: filter.type, sort: filter.sort }
    const count = filterOpportunities(D.posts, next).posts.length
    if (count)
      filterChoices.unshift({ label: 'Remote only · clear location, search and other filters', next, count })
  }
  const label = thresholdName(min)
  const active = [
    ...(filter.type || []),
    ...(filter.mode || []),
    selectedCities(filter).join(' or '),
    filter.skill !== 'All skills' && filter.skill,
    filter.source !== 'All sources' && filter.source,
    filter.query?.trim(),
  ]
    .filter(Boolean)
    .map(esc)
    .join(' · ')
  const reason = !counts[0]
    ? 'No listing matches this combination.' +
      (filter.mode?.length ? ' Only listings with a selected work mode are included.' : '')
    : best < 0
      ? 'These listings have no skill tags to compare with your profile.'
      : `Your highest match in ${counts[0] === 1 ? 'this role' : 'these ' + counts[0] + ' roles'} is ${best}%.`
  return empty(
    min ? `No matches at ${label}` : 'No matching opportunities',
    `<div class="matchHelp">${active ? `<strong>${active}</strong>` : ''}<p>${reason}</p>
    ${filterChoices.length ? `<div class="filterOptions">${filterChoices.map((choice, i) => btn('change-filter', `${esc(choice.label)} (${choice.count})`, 'soft', i)).join('')}</div>` : ''}
    ${
      min && anywhere && !filterChoices.length
        ? `<p>${anywhere === 1 ? 'One role meets' : anywhere + ' roles meet'} your minimum across all listings.</p>
    ${btn('match-only', 'Keep ' + min + '% minimum and clear other filters', 'primary')}`
        : ''
    }
    ${min && counts[0] ? btn('any-match', 'Remove minimum only', 'soft') : ''}
    ${reset}</div>`,
  )
}
function activeCriteria() {
  const items = []
  for (const key of ['cities', 'type', 'mode']) {
    filter[key]?.forEach((label, index) => items.push({ key, index, label }))
  }
  if (filter.city?.trim()) items.push({ key: 'city', label: filter.city })
  if (filter.skill && filter.skill !== 'All skills') items.push({ key: 'skill', label: filter.skill })
  if (filter.source && filter.source !== 'All sources') items.push({ key: 'source', label: filter.source })
  if (Number(filter.min)) items.push({ key: 'min', label: thresholdName(Number(filter.min)) })
  return items
}
let limit = 12
function results(more = false) {
  if (selectedCities(filter).length && typeof fetch === 'function') loadIndiaCities()
  if (indiaCities.size) suggestRemoteCities()
  $('#activeFilters').innerHTML = activeCriteria()
    .map(
      ({ label }, i) =>
        `<button type="button" class="soft" data-act="remove-filter" data-id="${i}" aria-label="Remove filter ${esc(label)}">${esc(label)}${ic('x')}</button>`,
    )
    .join('')
  for (const button of main.querySelectorAll('[data-act="quickFilter"]'))
    button.setAttribute('aria-pressed', String(quickFilterActive(button.dataset.id)))

  if (!more) limit = 12
  const selection = filterOpportunities(D.posts, filter)
  const { posts, counts } = selection
  if (filter.city?.trim() && !remotePhrase.test(normalize(filter.city)))
    $('#activeFilters').innerHTML += btn('add-city', '+ Add another location', 'link', 'hero')
  if (selection.includedRemote)
    $('#activeFilters').innerHTML +=
      `<small class="remoteHint">Includes ${selection.includedRemote} remote ${selection.includedRemote === 1 ? 'role' : 'roles'} listed for India or your state. Check eligibility on the original listing.</small>`
  for (const chip of main.querySelectorAll('.exploreShortcuts button')) {
    const values = {
      intern: ['type', 'Internship'],
      job: ['type', 'Entry-level job'],
      remote: ['mode', 'Remote'],
    }
    const option = values[chip.dataset.id]
    if (option) chip.querySelector('small').textContent = selection.options[option[0]].get(option[1]) || '0'
    else if (dashboardMode && chip.dataset.id === 'direct') {
      chip.querySelector('small').textContent = filterOpportunities(D.posts, {
        ...filter,
        source: 'SkillBridge',
      }).posts.length
    }
  }
  for (const box of main.querySelectorAll('#filters .check input')) {
    box.closest('label').querySelector('.optionCount').textContent =
      selection.options[box.name].get(box.value) || '0'
  }
  if (dashboardMode) {
    const n = activeCriteria().length
    $('.clearBoard').hidden = !n && !filter.query?.trim()
    $('.filterToggle').classList.toggle('hasFilters', n > 0)
  }
  $('#addCity').hidden = !filter.city?.trim()
  $('#applyFilters').textContent = `Apply filters (${posts.length})`
  const matchSelect = $('#filters [name=min]')
  if (matchSelect)
    matchLevels.forEach((n, i) => {
      matchSelect.options[i].textContent = `${thresholdName(n)} (${counts[i]})`
    })
  const sort = $('#sort').value
  if (sort === 'Newest') posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  if (sort === 'Deadline') posts.sort((a, b) => (a.deadline || 'z').localeCompare(b.deadline || 'z'))
  if (sort === 'Featured') {
    const tally = new Map()
    const rank = new Map()
    for (const p of posts) {
      const n = tally.get(p.company) || 0
      tally.set(p.company, n + 1)
      rank.set(
        p._id,
        n * 10 + (p.type === 'Internship' ? 0 : 1) + (p.url ? 1 : -10) + (p.skills.length ? 0 : 1),
      )
    }
    posts.sort((a, b) => rank.get(a._id) - rank.get(b._id))
  }
  $('#count').textContent = `${posts.length} opportunit${posts.length === 1 ? 'y' : 'ies'}`
  const visible = posts.slice(0, limit)
  resultIds = posts.map((p) => p._id)
  $('#list').innerHTML = !visible.length
    ? emptyResults(selection)
    : dashboardMode
      ? opportunityTable(visible)
      : visible.map(card).join('')
  if (!dashboardMode) previewRole(visible.some((p) => p._id === previewId) ? previewId : visible[0]?._id)
  if (posts.length > limit)
    $('#list').insertAdjacentHTML('beforeend', btn('more', 'Show more opportunities', 'soft'))
  icons()
}

const heading = (title, description = '', action = '') =>
  `<div class="between heading"><div><h1>${title}</h1><p>${esc(description)}</p></div>${action}</div>`
const timeline = (a) =>
  `<div class="tags timeline">${a.history.map((s) => `<div>${badge(s.status)}<small>${new Date(s.at).toLocaleString()}</small></div>`).join(ic('arrow-right'))}</div>`
const lesson = (r) =>
  `<a class="lesson" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><strong>${r.skill}</strong>${esc(r.title)}${ic('arrow-up-right')}</a>`
function editProfile() {
  main.innerHTML =
    heading('Edit profile', U.email, btn('profile', 'Cancel', 'soft')) +
    `<div class="columns"><section class="panel"><h2>Student details</h2>${form(
      'profile',
      field('name', 'Full name', U.name) +
        institutionField(U.college) +
        field('degree', 'Degree', U.degree) +
        field('year', 'Graduation year', U.year, 'number', 'min="1990" max="2100"') +
        `<label>Portfolio links (optional, one per line, up to three)<textarea name="links" rows="3">${esc(U.links.join('\n'))}</textarea></label>
    <h3>Self-reported skills</h3><p class="muted">Your match scores use these skills.</p>` +
        skillPicker(U.skills),
      'Save profile',
    )}</section>
    <aside class="panel stack"><h2>About your profile</h2><p>Choose your skills to see how you match each role. You can update these at any time.</p><p>Your assessment is scored separately. Saving your profile keeps all test results and remaining attempts.</p></aside></div>`
}
function availableSources(id) {
  const p = findPost(id) || {}
  return D.sources?.filter((j) =>
    id ? j._id === p.sourceKey : !D.posts.some((post) => post.sourceKey === j._id),
  )
}
function sourceOptions(sources) {
  return (
    sources
      .map((j) => `<option value="${esc(j._id)}">${esc(j.title)} · ${esc(locationLabel(j))}</option>`)
      .join('') || '<option value="">No openings in this location</option>'
  )
}
function edit(id) {
  const p = findPost(id) || {}
  const available = availableSources(id)
  if (!D.demo && !available?.length)
    return modal(
      'Employer listings',
      '<p>No matching employer opening is available to attach. Only current openings from your approved company can be published.</p>',
    )
  modal(
    id ? 'Edit posting' : 'New posting',
    form(
      'posting',
      `<input type="hidden" name="postId" value="${id || ''}">` +
        (D.demo
          ? field('title', 'Role title', p.title) +
            field('company', 'Company', p.company) +
            select('type', 'Opportunity type', D.types, p.type)
          : (id ? '' : locationSearch('source', available)) +
            `<label>Opening at ${esc(U.employer)}<select required name="sourceKey">${sourceOptions(available)}</select></label><small>Title, location and employer come from the original listing.</small>`) +
        `<label>Description<textarea rows="4" required name="description" maxlength="4000">${esc(p.description)}</textarea></label>` +
        select('mode', 'Work mode', D.modes, p.mode) +
        (D.demo
          ? field(
              'country',
              'Country',
              p.country || 'India',
              'text',
              'maxlength="80" autocomplete="country-name"',
            ) +
            `<label id="location" ${(p.mode || D.modes[0]) === 'Remote' ? 'hidden' : ''}>City or region<input name="location" value="${esc(p.location)}"></label>`
          : '') +
        field(
          'deadline',
          'Application deadline (end of day UTC)',
          p.deadline?.slice(0, 10),
          'date',
          `min="${new Date().toISOString().slice(0, 10)}"`,
        ) +
        '<h3>Required skills · choose at least one</h3>' +
        skillPicker(p.skills),
      id ? 'Save changes' : 'Publish posting',
    ),
  )
}
function staffLocations(posts) {
  if (!posts.length) return ''
  return `<div class="staffLocations">${locationSearch('staff', posts)}
    <span role="status" id="locationCount"></span></div>`
}
function filterStaff(value) {
  const rows = main.querySelectorAll('[data-job]')
  let count = 0
  for (const row of rows) {
    row.hidden = !matchesLocation(findPost(row.dataset.job), value)
    if (!row.hidden) count++
  }
  $('#locationCount').textContent = count
    ? `${count} of ${rows.length} shown`
    : 'No results here. Try another city or country.'
}
function postings() {
  main.innerHTML =
    heading(
      'My postings',
      'Manage internships and entry-level roles.',
      btn('edit', ic('plus') + ' New posting', 'primary'),
    ) +
    staffLocations(D.posts) +
    '<div class="stack">' +
    (D.posts
      .map(
        (
          p,
        ) => `<article class="panel stack" data-job="${p._id}"><div class="between">${jobName(p)}${badge(p.closed ? 'Closed' : p.unconfirmed ? 'Unconfirmed' : p.open ? (p.sourceUrl ? 'Campus posting' : 'Open') : 'Expired')}</div>${meta(p)}${sourceFacts(p)}${tags(p)}<p class="pre">${esc(p.description)}</p><div class="between foot">${btn('applicants', `Applicants (${D.applications.filter((a) => a.post === p._id).length}) ${ic('arrow-right')}`, 'link', p._id)}
  <div class="actions">${p.closed ? '' : btn('edit', 'Edit', 'soft', p._id) + btn('close', 'Close posting', 'plain', p._id)}</div></div></article>`,
      )
      .join('') || empty('No postings yet')) +
    '</div>'
}
let applicantPost = ''
function applicants() {
  const apps = D.applications.filter((a) => !applicantPost || a.post === applicantPost)
  main.innerHTML =
    heading(
      'Applicants',
      apps.length + ' applications',
      `<select id="applicantPost" aria-label="Filter by posting"><option value="">All postings</option>${D.posts.map((p) => `<option value="${p._id}" ${applicantPost === p._id ? 'selected' : ''}>${esc(p.title)} · ${esc(p.company)} · ${esc(locationLabel(p) || p.mode)}</option>`).join('')}</select>`,
    ) +
    staffLocations(apps.map((a) => findPost(a.post))) +
    '<div class="stack">' +
    (apps
      .map((a) => {
        const u = a.student,
          p = findPost(a.post)
        return `<article class="panel stack" data-job="${p._id}"><div class="between"><div><h2>${esc(u.name)}</h2>${esc(u.email)} · ${esc(campusLabel(u))} · ${esc(u.degree)} ${u.year || ''}</div>${badge(a.status)}</div><h3>${esc(p.title)} · ${esc(p.company)} · ${esc(locationLabel(p) || p.mode)}</h3>
    <div>Self-reported skills · ${u.skills.join(', ') || 'None'}</div><strong>Assessment results</strong>${assessment(u)}
    ${u.links.map((h) => `<a class="link" target="_blank" rel="noopener noreferrer" href="${esc(h)}">${esc(h)} ${ic('external-link')}</a>`).join('')}
    <div class="between foot">${timeline(a)}<div class="actions">${D.transitions[a.status].map((s) => btn('status', s === 'Selected' ? 'Select' : s === 'Rejected' ? 'Reject' : 'Shortlist', s === 'Rejected' ? 'plain' : 'primary', a._id + '-' + s)).join('')}</div></div></article>`
      })
      .join('') || empty('No applicants yet')) +
    '</div>'
}
function overview() {
  const r = D.report
  const rows = (obj) =>
    Object.entries(obj)
      .map(([k, v]) => `<div class="between row">${badge(k)}<b>${v}</b></div>`)
      .join('')
  main.innerHTML =
    heading('Placement overview', campusLabel(U), btn('refresh', ic('refresh-cw') + ' Refresh', 'soft')) +
    `<section class="stats">${[
      ['Students', r.students],
      ['Applications', r.applications],
      ['Shortlisted', r.stages.Shortlisted],
      ['Selected', r.stages.Selected],
    ]
      .map(([k, v]) => `<div class="panel">${k}<strong>${v}</strong></div>`)
      .join('')}</section>
  <div class="columns"><div class="stack"><section class="panel"><h2>Current application stages</h2>${rows(r.stages)}</section>
  <section class="panel"><h2>Opportunity types</h2>${Object.entries(r.byType)
    .map(([k, v]) => `<div class="row"><h3>${k}</h3>${v.total} applications · ${v.selected} selected</div>`)
    .join('')}</section></div>
  <section class="panel"><h2>Common skill gaps</h2><p>Students missing each skill across the roles they applied for. Each student counts once per skill.</p>
  ${r.gaps.map((g) => `<div class="row"><div class="between">${g.skill}<b>${g.count}</b></div><progress aria-label="${g.skill}" max="${r.students}" value="${g.count}"></progress></div>`).join('') || '<p>No skill gaps yet.</p>'}</section></div>`
}
let focusSkillRole
function buildSkillsMetrics(post, answers, resources) {
  const ratio = (n, d) => (d ? Math.round((100 * n) / d) : null)
  const gaps = (post?.missing || []).map((skill) => ({
    skill,
    resources: resources.filter((resource) => resource.skill === skill),
  }))
  const matched = post?.matched?.length || 0
  const skillTotal = post?.skills?.length || 0
  const answered = answers.filter((a) => typeof a.correct === 'boolean')
  const correct = answered.filter((a) => a.correct).length
  const covered = gaps.filter((gap) => gap.resources.length > 0).length
  return {
    gaps,
    matched,
    skillTotal,
    correct,
    answered: answered.length,
    covered,
    match: ratio(matched, skillTotal),
    assessment: ratio(correct, answered.length),
    coverage: ratio(covered, gaps.length),
  }
}
function skillMetric(label, value, detail, formula) {
  return `<article class="panel skillMetric"><h3>${label}</h3>
    ${value === null ? '<strong class="skillUnavailable">Not available yet</strong>' : `<strong>${value}%</strong><meter min="0" max="100" value="${value}" aria-label="${label}">${value}%</meter>`}
    <p>${detail}</p><small>${formula}</small></article>`
}
function skillInsights(post) {
  const s = buildSkillsMetrics(post, U.assessment || [], D.resources)
  const overlap = post?.url
  const matched = post?.matched || []
  return `<div class="skillMetrics">
    ${skillMetric(
      overlap ? 'Estimated role overlap' : 'Required skills match',
      s.match,
      post
        ? `${s.matched} of ${s.skillTotal} ${overlap ? 'listing skill tags' : 'required skills'} matched`
        : 'Add profile skills and choose a listing.',
      overlap
        ? 'Matched profile skills / listing skill tags. Tags may be optional.'
        : 'Matched self-reported skills / required skills. Not a hiring prediction.',
    )}
    ${D.publicOnly ? `<article class="panel skillMetric"><h3>My skills</h3><strong>${U.skills.length}</strong>
      <p>Selected in this browser</p><small>Update your skills to compare different roles.</small></article>` : skillMetric(
      'Latest assessment score',
      U.assessmentScore ? U.assessmentScore.marks * 2 : null,
      U.assessmentScore ? scoreText(U.assessmentScore) : 'Take the assessment to see your score.',
      'Weighted marks across three sections. Separate from your role match.',
    )}
    ${skillMetric(
      'Resource coverage',
      s.coverage,
      post
        ? s.gaps.length
          ? `${s.covered} of ${s.gaps.length} missing skills have a resource`
          : 'No missing skill tags for this role.'
        : 'Choose a role to see which gaps have resources.',
      'Missing skills with a resource / all missing skills. Lesson completion is not tracked.',
    )}
  </div>
  ${
    post
      ? `<div class="skillDetails">
    <section class="panel stack"><h2>Skills you already list</h2>${matched.length ? `<div class="tags">${matched.map((skill) => `<span class="good">${ic('check')}${esc(skill)}</span>`).join('')}</div>` : '<p>None of your profile skills match this role yet.</p>'}
    ${btn('details', 'View role details', 'link', esc(post._id))}</section>
    <section class="panel stack"><h2>What to learn next</h2>
    ${
      s.gaps.length
        ? `<ul class="skillGapList">${[...s.gaps]
            .sort((a, b) => Number(Boolean(b.resources.length)) - Number(Boolean(a.resources.length)))
            .map(
              ({ skill, resources }) =>
                `<li><strong>${esc(skill)}</strong>${resources.length ? lesson(resources[0]) : '<small>No resource in the catalogue yet.</small>'}</li>`,
            )
            .join('')}</ul>`
        : '<p>You list every skill tag for this role. You can still explore the catalogue below.</p>'
    }
    </section></div>`
      : ''
  }`
}
function learning() {
  const catalogue = `<section class="stack"><h2>Resource catalogue</h2>${D.resources.map(lesson).join('') || empty('No resources available')}</section>`
  if (!D.publicOnly && U?.role !== 'student') {
    main.innerHTML =
      heading(
        U ? 'Learning resources' : 'Build Skills',
        'Explore training by skill.',
        U?.role === 'recruiter' ? btn('resource', ic('plus') + ' Publish resource', 'primary') : '',
      ) +
      (!U && !D.publicOnly
        ? `<div class="panel stack skillGuest"><h2>See a plan based on your skills</h2><p>Sign in to compare your profile with an opportunity and find resources for the gaps.</p><div>${btn('login', 'Sign in', 'primary')}</div></div>`
        : '') +
      catalogue
    return
  }
  const roles = D.posts
    .filter((p) => discoverable(p) && p.skills?.length && Number.isFinite(p.percent))
    .sort((a, b) => Number(Boolean(a.url)) - Number(Boolean(b.url)) || b.percent - a.percent)
  const chosen = roles.find((p) => p._id === focusSkillRole) || roles[0]
  main.innerHTML = `<div class="stack skillPage">
    <section class="panel skillHero"><div><p class="skillLabel">Student learning dashboard</p><h1>Build Skills</h1><p>Choose an opportunity, see what you already bring, and find a resource for your next skill.</p></div>
    <div class="actions">${btn(D.publicOnly ? 'browser-skills' : 'edit-profile', 'Edit profile skills', 'soft')}${D.publicOnly ? '' : assessmentLink()}</div></section>
    ${
      roles.length
        ? `<label class="skillRole panel">Focus opportunity<select id="focusSkillRole" aria-controls="skillInsights">${roles.map((p) => `<option value="${esc(p._id)}"${p === chosen ? ' selected' : ''}>${esc(`${p.title} / ${p.company}${p.url ? ' (employer listing)' : ''}`)}</option>`).join('')}</select></label>`
        : `<p class="panel">${U.skills.length ? 'No listings have comparable skill tags right now.' : 'Add at least one profile skill to compare it with a listing.'}</p>`
    }
    <div id="skillInsights" class="stack" aria-live="polite">${skillInsights(chosen)}</div>
    ${catalogue}</div>`
}
function render(keepLimit = false) {
  header()
  if (page === 'explore') explore(keepLimit)
  if (page === 'learning') learning()
  if (['applications', 'saved'].includes(page)) {
    const saved = page === 'saved'
    main.innerHTML =
      heading(saved ? 'Saved opportunities' : 'My applications', D.publicOnly
        ? 'Stored only in this browser. Anyone using this browser profile can see these records.' : '') +
      '<div class="stack">' +
      (!U
        ? empty(
            saved ? 'Keep a shortlist of roles' : 'Track your applications',
            '<p>' +
              (saved
                ? 'Sign in to save opportunities and revisit them later.'
                : 'Sign in to view your history and record applications submitted on external sites.') +
              '</p><div class="actions">' +
              btn('login', 'Sign in', 'primary') +
              '<a class="link" href="#explore">Explore opportunities</a></div>',
          )
        : saved
          ? D.posts.filter(savedByUser).map(card).join('') ||
            empty('No saved opportunities', 'Bookmark a role to save it here.')
          : externalHistory() +
              D.applications
                .map(
                  (a) =>
                    `<article class="panel stack"><div class="between">${jobName(findPost(a.post))}${badge(a.status)}</div><div class="between foot">${timeline(a)}${btn('details', 'View details ' + ic('arrow-right'), 'link', a.post)}</div></article>`,
                )
                .join('') ||
            empty('No applications yet', '<a class="link" href="#explore">Browse opportunities</a>')) +
      '</div>'
  }
  if (
    page !== 'assessment' ||
    examSession?.owner !== U?._id ||
    !D.exam?.active ||
    examSession?.deadline !== D.exam?.deadline
  )
    examSession = null
  if (page === 'profile') profile()
  if (page === 'edit-profile') editProfile()
  if (page === 'assessment') assessmentPage()
  if (page === 'posts') postings()
  if (page === 'applicants') applicants()
  if (page === 'overview') overview()
  icons()
}
let dashboardRequest = 0
async function load(message, keepLimit = false) {
  const request = ++dashboardRequest
  main.setAttribute('aria-busy', 'true')
  try {
    const dashboard = await api('dashboard')
    if (request !== dashboardRequest) return
    dashboard.clockOffset = dashboard.serverTime ? dashboard.serverTime - Date.now() : 0
    D = dashboard
    U = D.publicOnly ? browserPreferences(D.skills) : D.user
    if (D.publicOnly) browserMatches(D.posts, U.skills)
    render(keepLimit)
    syncExamClock(D.exam)
    tickExam()
    if (message) toast(message)
  } catch (e) {
    if (request !== dashboardRequest) return
    main.innerHTML = `<div class="panel empty" role="alert">${esc(e.message)} ${btn('refresh', 'Retry', 'link')}</div>`
    console.error(e)
  } finally {
    if (request === dashboardRequest) main.removeAttribute('aria-busy')
  }
}
function go(where) {
  dialog.close()
  if (location.hash === '#' + where) render()
  else location.hash = where
}
async function change(path, method, data, message, where) {
  const response = await api(path, method, data)
  if (where === 'home') where = { student: 'explore', officer: 'overview', recruiter: 'posts' }[response.role]
  dialog.close()
  if (where) {
    filter = {}
    applicantPost = ''
    history.replaceState(null, '', '#' + where)
    window.scrollTo(0, 0)
  }
  await load(message)
}
function restoreExploreLayout() {
  const expanded = $('#filterTray').classList.contains('expanded')
  header()
  explore(true)
  if (expanded) {
    $('#filterTray').classList.add('expanded')
    $('.filterToggle').setAttribute('aria-expanded', 'true')
  }
  $('.layoutSwitch').focus({ preventScroll: true })
}

async function action(a, id) {
  if (D.publicOnly && a === 'browser-skills')
    return modal('My skills', form('browser-skills',
      '<p>Choose your skills to compare roles, see gaps and find lessons. Skills, bookmarks and application notes stay in this browser and may be visible to others who use it.</p>' +
      skillPicker(U.skills), 'Update my matches'))
  if (D.publicOnly && ['save', 'log', 'removeLog'].includes(a)) return browserAction(a, id)
  if (a === 'dismiss') dialog.close()
  if (a === 'login' || a === 'register') auth(a === 'register')
  if (a === 'account')
    modal(
      esc(U.name),
      `<div class="stack">${esc(U.email)}${U.role === 'student' ? btn('profile', 'My profile & assessment', 'soft') : ''}${btn('logout', 'Sign out', 'primary')}</div>`,
    )
  if (a === 'logout') return change('logout', 'POST', {}, 'Signed out', 'explore')
  if (a === 'more') {
    limit += 12
    results(true)
  }
  if (a === 'log') return change('external/' + id + '/log', 'POST', {}, 'Recorded privately', 'applications')
  if (a === 'removeLog') return change('external/' + id + '/log', 'DELETE', {}, 'Record removed')
  if (a === 'profile') go('profile')
  if (a === 'edit-profile') go('edit-profile')
  if (a === 'quiz') go('assessment')
  if (a.startsWith('exam-')) return examAction(a, id)
  if (a === 'refresh') return load()
  if (a === 'remove-filter') {
    const item = activeCriteria()[id]
    if (!item) return
    if (item.index == null) delete filter[item.key]
    else filter[item.key].splice(item.index, 1)
    explore()
    const next = $('#activeFilters').children[id] || $('#activeFilters').lastElementChild
    ;(next || $('#count')).focus({ preventScroll: true })
    return
  }
  if (a === 'compare-mode') {
    comparison = comparison ? null : []
    $('.compareToggle').setAttribute('aria-pressed', String(!!comparison))
    $('#comparison').innerHTML = comparisonBar()
    results(true)
    if (!comparison) $('.compareToggle').focus()
    return
  }
  if (a === 'drop-comparison') {
    comparison = comparison.filter((item) => item !== id)
    updateComparison()
    $('#comparison button:enabled').focus({ preventScroll: true })
    return
  }
  if (a === 'compare-now') return compareJobs()
  if (a === 'compare-details') return details(id, true)
  if (a === 'layout') {
    const url = new URL(location.href)
    url.searchParams.set('view', dashboardMode ? 'classic' : 'dashboard')
    history.pushState(null, '', url)
    restoreExploreLayout()
    return
  }
  if (a === 'view' && ['split', 'list', 'grid'].includes(id)) {
    boardView = id
    $('#list').dataset.view = id
    for (const button of main.querySelectorAll('[data-act="view"]'))
      button.setAttribute('aria-pressed', String(button.dataset.id === id))
    return
  }
  if (a === 'quickFilter' && ['intern', 'job', 'remote', 'direct'].includes(id)) {
    const wasActive = quickFilterActive(id)
    if (id === 'direct') filter.source = wasActive ? 'All sources' : 'SkillBridge'
    else {
      const [key, value] =
        id === 'remote' ? ['mode', 'Remote'] : ['type', id === 'intern' ? 'Internship' : 'Entry-level job']
      if ((dashboardMode || id === 'remote') && !wasActive) filter[key] = [value]
      else
        filter[key] = wasActive
          ? (filter[key] || []).filter((item) => item !== value)
          : [...(filter[key] || []), value]
    }
    const panelOpen = $('aside').classList.contains('expanded')
    explore()
    if (panelOpen) {
      $('aside').classList.add('expanded')
      $('.filterToggle').setAttribute('aria-expanded', 'true')
    }
    main.querySelector('[data-act="quickFilter"][data-id="' + id + '"]')?.focus({ preventScroll: true })
  }

  if (a === 'add-city' || a === 'remove-city') {
    const panelOpen = $('aside').classList.contains('expanded')
    if (a === 'add-city') {
      filter.cities = [...new Set(selectedCities(filter))]
      filter.city = ''
    } else filter.cities.splice(Number(id), 1)
    explore()
    if (panelOpen) {
      $('aside').classList.add('expanded')
      $('.filterToggle').setAttribute('aria-expanded', 'true')
    }
    $(id === 'hero' ? '#heroPlace' : '#explorePlace').focus({ preventScroll: true })
    return
  }
  if (a === 'match-only' || a === 'any-match' || a === 'reset' || a === 'change-filter') {
    if (a === 'change-filter') filter = filterChoices[id].next
    else if (a === 'match-only') filter = { min: filter.min, sort: filter.sort }
    else if (a === 'any-match') delete filter.min
    else filter = {}
    explore()
    $('#count').scrollIntoView({ block: 'nearest' })
    $('#count').focus({ preventScroll: true })
    return
  }
  if (a === 'filters') {
    const panel = $('aside')
    const open = panel.classList.toggle('expanded')
    $('.filterToggle').setAttribute('aria-expanded', String(open))
    if (open) $('#explorePlace').focus()
    else $('.filterToggle').focus()
  }
  if (a === 'role-section') {
    previewSection = id
    for (const control of main.querySelectorAll('.previewTabs button')) {
      const selected = control.dataset.id === id
      control.setAttribute('aria-pressed', String(selected))
      document.getElementById(control.getAttribute('aria-controls')).hidden = !selected
    }
    return
  }
  if (a === 'step-role') {
    const index = resultIds.indexOf(previewId) + Number(id)
    const next = resultIds[index]
    if (!next) return
    if (index >= limit) {
      limit += 12
      previewId = next
      results(true)
    } else {
      previewRole(next)
      icons()
    }
    $('#list [aria-current]')?.scrollIntoView({ block: 'nearest' })
    const target = $('#preview [data-act="step-role"][data-id="' + id + '"]')
    const button = target.disabled ? $('#preview button:enabled') : target
    button?.focus({ preventScroll: true })
    return
  }
  if (a === 'details' && $('#preview')?.getClientRects?.().length) {
    previewRole(id)
    icons()
    if ($('#preview').getBoundingClientRect().top > window.innerHeight * 0.52)
      $('#preview').scrollIntoView({ block: 'start' })
    return
  }
  if (a === 'details' || a === 'expand-role') details(id)
  if (a === 'employer') employerPage(id)
  if (a === 'pick-place') {
    $('#currentPlace').value = id
    $('#placeChoices').replaceChildren()
    $('#placeStatus').textContent = 'Location selected. Choose Copy to use it on the employer’s form.'
    dialog.querySelector('[data-act="copy-place"]').focus()
  }
  if (a === 'copy-place') return copyPlace()
  if (a === 'copy-campus') return copyCampus(id)
  if (a === 'save' || a === 'apply') {
    if (!U) return auth()
    const saved = !savedByUser(findPost(id))
    return a === 'apply'
      ? change('posts/' + id + '/apply', 'POST', {}, 'Application submitted', 'applications')
      : change(
          (findPost(id).url ? 'external/' : 'posts/') + id + '/save',
          'PUT',
          { saved },
          saved ? 'Opportunity saved' : 'Removed from saved',
        )
  }
  if (a === 'edit') edit(id)
  if (a === 'close')
    modal(
      'Close posting?',
      `<p>${esc(findPost(id).title)} will stop accepting applications. You can still manage current applicants.</p>` +
        btn('confirmClose', 'Close posting', 'primary', id),
    )
  if (a === 'confirmClose') return change('posts/' + id + '/close', 'POST', {}, 'Posting closed')
  if (a === 'applicants') {
    applicantPost = id
    go('applicants')
  }
  if (a === 'status' || a === 'confirmStatus') {
    const [aid, status] = id.split('-'),
      app = D.applications.find((x) => x._id === aid)
    if (a === 'status' && status !== 'Shortlisted')
      return modal(
        'Confirm decision',
        `<p>Mark ${esc(app.student.name)} as ${status}? This decision is final.</p>` +
          btn('confirmStatus', 'Confirm', 'primary', id),
      )
    return change(
      'posts/' + app.post + '/applications/' + aid,
      'PATCH',
      { status },
      'Status updated to ' + status,
    )
  }
  if (a === 'resource')
    modal(
      'Publish resource',
      form(
        'resource',
        field('title', 'Resource title') +
          select('skill', 'Skill', D.skills) +
          field('url', 'Resource link', '', 'url'),
        'Publish resource',
      ),
    )
}
function readFilters(fd) {
  Object.assign(filter, {
    city: $('#explorePlace').value,
    mode: fd.getAll('mode'),
    type: fd.getAll('type'),
    skill: fd.get('skill'),
    source: fd.get('source'),
    min: fd.get('min'),
  })
}
async function submit(f) {
  const fd = new FormData(f),
    b = Object.fromEntries(fd)
  delete b.collegeSearch
  if (D.publicOnly && f.id === 'browser-skills') return browserAction('skills', '', fd.getAll('skills'))
  if (f.id === 'filters') {
    readFilters(fd)
    results()
    $('aside').classList.remove('expanded')
    $('.filterToggle')?.setAttribute('aria-expanded', 'false')
    $('#count').focus({ preventScroll: true })
    $('#count').scrollIntoView({ block: 'start' })
    return
  }
  if (f.id === 'search') {
    filter.query = b.query
    results()
    $('#count').scrollIntoView({ block: 'nearest' })
    return
  }
  if (f.id === 'login' || f.id === 'register')
    return change(
      f.id,
      'POST',
      b,
      f.id === 'login' ? 'Signed in' : 'Registration complete. Your details are saved.',
      f.id === 'login' ? 'home' : 'profile',
    )
  if (f.id === 'profile')
    return change(
      'profile',
      'PUT',
      {
        ...b,
        year: Number(b.year),
        links: b.links
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean),
        skills: fd.getAll('skills'),
      },
      'Profile saved',
      'profile',
    )
  if (f.id === 'posting')
    return change(
      b.postId ? 'posts/' + b.postId : 'posts',
      b.postId ? 'PUT' : 'POST',
      { ...b, skills: fd.getAll('skills') },
      b.postId ? 'Posting updated' : 'Posting published',
    )
  if (f.id === 'resource') return change('resources', 'POST', b, 'Resource published')
}
async function run(el, fn) {
  if (busy) return
  busy = true
  if (el && !['details', 'view', 'role-section', 'compare-mode'].includes(el.dataset?.act)) el.disabled = true
  const area = dialog.open ? dialog : main
  const error = area.querySelector('.error')
  if (error) error.textContent = ''
  try {
    await fn()
  } catch (e) {
    if (error) error.textContent = e.message
    else if (dialog.open) {
      dialog.querySelector('.feedback')?.remove()
      dialog.insertAdjacentHTML('beforeend', `<p role="alert" class="error feedback">${esc(e.message)}</p>`)
    } else toast(e.message)
  } finally {
    if (el) el.disabled = false
    busy = false
  }
}
dialog.addEventListener('close', () => {
  refreshIdleExplore()
  if (dialog.open || !$('#currentPlace')) return
  $('#currentPlace').value = ''
  $('#placeChoices').replaceChildren()
  $('#placeStatus').textContent = ''
})
document.addEventListener('click', (e) => {
  if (e.target.matches('.comparePick')) return
  const el = e.target.closest('[data-act]')
  if (el) run(el, () => action(el.dataset.act, el.dataset.id))
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  run(e.submitter, () => submit(e.target))
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.matches('.comparePick') && comparison) {
    if (el.checked && comparison.length < 3) comparison.push(el.value)
    if (!el.checked) comparison = comparison.filter((id) => id !== el.value)
    updateComparison()
    return
  }
  if (el.matches('[data-college-group]')) {
    const school = el.closest('.school')
    const input = school.querySelector('[name=collegeSearch]')
    lookup(
      input,
      0,
      !!school.querySelector('[name=college]')?.value ||
        !input.value.trim() ||
        school.dataset.browse === 'true',
    )
  }
  if (el.closest('#filters')) {
    readFilters(new FormData($('#filters')))
    results()
  }
  if (el.id === 'focusSkillRole' && page === 'learning' && (D.publicOnly || U?.role === 'student')) {
    focusSkillRole = el.value
    const post = findPost(focusSkillRole)
    if (discoverable(post) && Number.isFinite(post.percent)) {
      $('#skillInsights').innerHTML = skillInsights(post)
      icons()
    }
  }
  if (el.id === 'sort') {
    filter.sort = el.value
    results()
  }
  if (el.id === 'applicantPost') {
    applicantPost = el.value
    applicants()
    icons()
  }
  if (el.matches('#posting [name=mode]') && $('#location')) $('#location').hidden = el.value === 'Remote'
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'currentPlace') searchPlace(e.target)
  if (e.target.dataset.place === 'staff') filterStaff(e.target.value)
  if (e.target.dataset.place === 'source') {
    const select = $('#posting [name=sourceKey]')
    const current = select.value
    const choices = availableSources().filter((p) => matchesLocation(p, e.target.value))
    select.innerHTML = sourceOptions(choices)
    if (choices.some((p) => p._id === current)) select.value = current
  }
  if (e.target.dataset.place === 'explore') {
    filter.city = e.target.value
    $(e.target.id === 'heroPlace' ? '#explorePlace' : '#heroPlace').value = filter.city
    results()
  }
  if (e.target.name === 'collegeSearch') lookup(e.target)
  if (e.target.matches('.skillSearch')) {
    const search = e.target.value.trim().toLowerCase()
    for (const label of e.target.nextElementSibling.children)
      label.hidden = !label.textContent.toLowerCase().includes(search)
  }
  if (e.target.name === 'query') {
    filter.query = e.target.value
    results()
  }
})
$('.skip').addEventListener('click', (e) => {
  e.preventDefault()
  main.focus()
})
// Layout switches change the query string without triggering hashchange.
window.addEventListener('popstate', () => {
  if (page !== 'explore' || (location.hash && location.hash !== '#explore')) return
  if (usesDashboard() === dashboardMode || !$('#filterTray')) return
  dialog.close()
  restoreExploreLayout()
})
window.addEventListener('hashchange', () => {
  dialog.close()
  window.scrollTo(0, 0)
  load()
})
window.addEventListener('focus', () => {
  if (D && !busy && !dialog.open && ['applications', 'overview', 'applicants'].includes(page)) load()
})
load()
