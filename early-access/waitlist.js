'use strict';
(() => {
  const endpoint = 'https://mrvaqqpqrlvmydevaqgt.supabase.co/functions/v1/waitlist';
  const game = document.documentElement.dataset.game;
  const korean = game === 'ko';
  const language = korean ? 'Korean' : 'Japanese';
  const country = korean ? 'Korea' : 'Japan';
  const $ = id => document.getElementById(id);
  const form = document.querySelector('form');
  const submit = form.querySelector('button');
  const email = $('email');
  const message = $('message');
  const privacy = document.querySelector('dialog');
  const params = new URLSearchParams(location.search);
  const qa = params.get('qa') === '1';
  const privateMode = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  const storageKey = 'early_access_' + game + (qa ? '_qa' : '');
  const surveyVersion = 2;
  const questions = [
    {
      key: 'level', title: 'How much ' + language + ' do you speak?',
      choices: [
        ['beginner', 'I’m starting from zero'],
        ['words', 'I know a few words and phrases'],
        ['conversation', 'I can have simple conversations'],
        ['comfortable', 'I can speak comfortably']
      ]
    },
    {
      key: 'challenge', title: 'What’s hardest about learning ' + language + '?',
      choices: [
        ['vocabulary', 'Remembering words'],
        ['listening', 'Understanding native speakers'],
        ['sentences', 'Putting sentences together'],
        ['pronunciation', 'Getting the pronunciation right'],
        ['confidence', 'Feeling confident enough to speak'],
        ['motivation', 'Staying motivated']
      ]
    },
    {
      key: 'motivation', title: 'Why are you learning ' + language + '?',
      choices: [
        ['travel', 'Traveling to ' + country],
        ['media', korean ? 'Understanding K-dramas and K-pop' : 'Understanding anime and manga'],
        ['friends', 'Making ' + language + ' friends'],
        ['relocation', 'Living, working or studying in ' + country],
        ['family', 'Talking to family or a partner'],
        ['fun', 'Just for fun']
      ]
    },
    {
      key: 'open_world', title: 'Have you ever played an open‑world game?',
      hint: 'In these games, you can explore freely and choose what to do next.',
      choices: [
        ['yes', 'Yes'],
        ['no', 'No'],
        ['unsure', 'I’m not sure']
      ]
    },
    {
      key: 'gender', title: 'What’s your gender?',
      choices: [
        ['woman', 'Woman'],
        ['man', 'Man'],
        ['nonbinary', 'Non-binary'],
        ['prefer_not', 'Prefer not to say']
      ]
    }
  ];
  const progress = document.querySelector('.progress');
  progress.replaceChildren(...questions.map(() => document.createElement('i')));

  // One random identifier per game and tab. Never store an address or survey token here.
  function randomHex(n) {
    return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  }
  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return [randomHex(4), randomHex(2), '4' + randomHex(2).slice(1), 'a' + randomHex(2).slice(1), randomHex(6)].join('-');
  }
  function visitorId() {
    const id = newId();
    if (privateMode) return id;
    try {
      const prior = sessionStorage.getItem(storageKey);
      if (prior && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(prior)) return prior;
      sessionStorage.setItem(storageKey, id);
    } catch { /* Storage may be disabled in an embedded browser. */ }
    return id;
  }
  function tag(key) {
    const value = params.get('utm_' + key)?.trim().toLowerCase();
    return value && /^[a-z0-9][a-z0-9 _-]{0,59}$/.test(value) ? value.replace(/ +/g, '-') : null;
  }
  function channel() {
    const tagged = tag('source');
    if (tagged) return ({ ig: 'instagram', tt: 'tiktok', yt: 'youtube', fb: 'facebook' })[tagged] || tagged;
    const ref = document.referrer || '';
    const agent = navigator.userAgent;
    if (/tiktok|musical_ly|bytedance|bytedancewebview|trill/i.test(agent) || /\/\/([\w-]+\.)*tiktok\.com\//i.test(ref)) return 'tiktok';
    if (/Instagram/i.test(agent) || /\/\/([\w-]+\.)*instagram\.com\//i.test(ref)) return 'instagram';
    if (/YouTube/i.test(agent) || /\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(ref)) return 'youtube';
    if (/FBAN|FBAV/i.test(agent) || /\/\/([\w-]+\.)*facebook\.com\//i.test(ref)) return 'facebook';
    return ref ? 'referral' : 'direct';
  }
  const device = /iPad|Tablet/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) >= 720)
    ? 'tablet' : /Mobi|iPhone|Android/.test(navigator.userAgent) || Math.min(innerWidth, innerHeight) < 560 ? 'mobile' : 'desktop';
  const details = privateMode ? {source: 'private'} : {
    source: channel(), device, medium: tag('medium'), campaign: tag('campaign'), content: tag('content')
  };
  const base = { game, visitor: visitorId(), qa, private: privateMode, survey_version: surveyVersion, ...details };
  const elapsed = () => Math.round(performance.now() / 1000);
  async function request(op, data, ttl = 10500) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ttl);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', keepalive: true, signal: controller.signal,
        priority: op === 'signup' ? 'high' : op === 'survey' ? 'auto' : 'low',
        headers: {'Content-Type':'text/plain;charset=UTF-8'},
        body: JSON.stringify({...base, seconds: elapsed(), op, ...data})
      });
      if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
      const result = await response.json();
      if (result.ok !== true) throw new Error('Please retry');
      return result;
    } finally { clearTimeout(timeout); }
  }
  // Only analytics waits for this optional lookup. Playback and signup run independently.
  async function lookupCountry() {
    if (!privateMode && location.hostname.endsWith('mymelos.com')) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      try {
        const r = await fetch('/cdn-cgi/trace', {
          signal: controller.signal, credentials: 'omit', cache: 'no-store',
          referrerPolicy: 'no-referrer', priority: 'low'
        });
        if (r.ok) base.country = (await r.text()).match(/^loc=([A-Z]{2})$/m)?.[1];
      } catch { /* Optional context never blocks the form. */ }
      finally { clearTimeout(timeout); }
    }
  }
  // Count a quick submission or exit even if the lookup is still pending.
  let viewRequest;
  function reportView() {
    return viewRequest ??= request('view', {}, 6500).catch(() => {});
  }
  const viewed = lookupCountry().then(reportView);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void reportView();
  });
  window.addEventListener('pagehide', reportView, {once: true});
  function signal(event, extra = {}) {
    if (privateMode) return;
    const seconds = elapsed();
    void viewed.then(() => request('signal', {event, ...extra, seconds}, 5000)).catch(() => {});
  }
  const videoTimer = setTimeout(() => { if (!document.hidden) signal('video_failed'); }, 8000);
  window.addEventListener('background-ready', event => {
    clearTimeout(videoTimer);
    signal('video_ready', event.detail);
  }, {once: true});
  email.addEventListener('focus', () => signal('email_focused'), {once: true});
  $('privacy').addEventListener('click', () => privacy.showModal());
  $('close').addEventListener('click', () => privacy.close());

  function show(stage, heading) {
    document.body.dataset.stage = stage;
    for (const panel of document.querySelectorAll('main > section')) panel.hidden = panel.id !== stage;
    $(heading).focus({preventScroll: true});
    if (!document.documentElement.classList.contains('full-bleed') && scrollY) scrollTo(0, 0);
  }
  function invalid() {
    email.setAttribute('aria-invalid', 'true');
    message.textContent = 'Enter a valid email address.';
    email.focus();
    signal('signup_invalid');
  }
  let receipt;
  let previousAddress = '';
  let saved = false;
  email.addEventListener('input', () => {
    message.textContent = '';
    email.removeAttribute('aria-invalid');
  });
  // On iOS, blurring on press re-centers the form before the click lands.
  // Keep focus through the tap. Only a valid submission dismisses the keyboard.
  submit.addEventListener('mousedown', event => {
    if (event.button === 0 && document.activeElement === email) event.preventDefault();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || saved) return;
    const address = email.value.trim().toLowerCase();
    if (!email.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return invalid();
    if (address !== previousAddress) {
      receipt = randomHex(32);
      previousAddress = address;
    }
    message.textContent = '';
    email.removeAttribute('aria-invalid');
    submit.disabled = true;
    submit.textContent = 'Submitting…';
    form.setAttribute('aria-busy', 'true');
    email.readOnly = true;
    email.blur();
    void reportView();
    signal('signup_attempted');
    try {
      const response = await request('signup', {email: address, company: $('company').value, receipt});
      saved = true;
      form.reset();
      previousAddress = '';
      if (response.popular) {
        $('wave').append(document.createElement('br'), '1,000+ people have joined the list.');
      }
      show('joined', 'welcome');
    } catch (err) {
      email.readOnly = false;
      submit.disabled = false;
      submit.textContent = 'Submit';
      if (err.status === 422) return invalid();
      message.textContent = err.status === 429 ? 'Too many attempts. Please try again in a few minutes.'
        : 'We couldn’t confirm your signup. Please try again.';
      signal('signup_error');
    } finally { form.removeAttribute('aria-busy'); }
  });
  submit.disabled = false;

  // Each answer is write-once. A later, cumulative save also covers a dropped request.
  const answers = {};
  let index = 0;
  let picking = false;
  let finished = false;
  async function saveAnswers(last = false) {
    const state = { receipt, answers: {...answers} };
    try {
      await request('survey', state);
    } catch {
      if (!last) return;
      try { await request('survey', state); }
      catch { $('retry').hidden = false; }
    }
  }
  function finish() {
    if (finished) return;
    finished = true;
    show('done', 'finish');
    void saveAnswers(true);
  }
  function ask() {
    const question = questions[index];
    $('step').textContent = 'Question ' + (index + 1) + ' of ' + questions.length;
    Array.from(progress.children).forEach((el, i) => el.classList.toggle('active', i <= index));
    $('question').textContent = question.title;
    $('hint').textContent = question.hint || '';
    $('hint').hidden = !question.hint;
    $('question').setAttribute('aria-describedby', question.hint ? 'step hint' : 'step');
    const controls = question.choices.map(([value, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice';
      button.textContent = label;
      button.addEventListener('click', () => {
        if (picking || finished) return;
        picking = true;
        button.classList.add('selected');
        answers[question.key] = value;
        const last = ++index === questions.length;
        if (!last) void saveAnswers();
        setTimeout(() => {
          if (last) finish();
          else ask();
          picking = false;
        }, 145);
      });
      return button;
    });
    $('choices').replaceChildren(...controls);
    show('survey', 'question');
  }
  $('start').addEventListener('click', () => {
    if (!saved || finished) return;
    ask();
    void saveAnswers();
  }, {once:true});
  $('retry').querySelector('button').addEventListener('click', async () => {
    $('retry').hidden = true;
    await saveAnswers(true);
  });
})();
