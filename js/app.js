(() => {
  'use strict';

  const MIN_INTERVAL_MINUTES = 1;
  const MAX_INTERVAL_MINUTES = 1440;
  const DEFAULT_INTERVAL_MINUTES = 2;
  const RING_RADIUS = 96;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const STORAGE_KEY = 'salawat-reminder-v3';
  const LEGACY_STORAGE_KEY = 'salawat-reminder-v2';
  const KEEPALIVE_SRC = 'audio/keepalive.mp3';
  /* v2: counts[] follows the current 8-dhikr order (audio/7.mp3 unused). */
  const COUNTS_VERSION = 2;

  const adhkar = [
    {
      text: 'اللَّهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى نَبِيِّنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.'
    },
    {
      text: 'صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ.'
    },
    {
      text: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ، كَمَا صَلَّيْتَ عَلَى إِبْرَاهِيمَ وَعَلَى آلِ إِبْرَاهِيمَ، إِنَّكَ حَمِيدٌ مَجِيدٌ.'
    },
    {
      text: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ.'
    },
    {
      text: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ النَّبِيِّ الْأُمِّيِّ وَعَلَى آلِهِ وَصَحْبِهِ وَسَلِّمْ.'
    },
    {
      text: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ.'
    },
    {
      text: 'رَبِّ إِنِّي لِمَا أَنْزَلْتَ إِلَيَّ مِنْ خَيْرٍ فَقِيرٌ.',
      source: 'سورة القصص — الآية ٢٤'
    },
    {
      /* This clip keeps its original file name audio/8.mp3. audio/7.mp3 (the
         removed dhikr) stays in audio/ but is no longer tied to any dhikr. */
      text: 'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي؛ فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
      audioIndex: 8
    }
  ];

  const els = {
    ring: document.getElementById('ringProgress'),
    timerWrap: document.getElementById('timerWrap'),
    time: document.getElementById('timerTime'),
    timerLabel: document.getElementById('timerLabel'),
    dhikr: document.getElementById('dhikr'),
    source: document.getElementById('dhikrSource'),
    toggleBtn: document.getElementById('toggleBtn'),
    toggleLabel: document.getElementById('toggleLabel'),
    nextBtn: document.getElementById('nextBtn'),
    muteBtn: document.getElementById('muteBtn'),
    muteLabel: document.getElementById('muteLabel'),
    installBtn: document.getElementById('installBtn'),
    tapBtn: document.getElementById('tapBtn'),
    unlockBanner: document.getElementById('unlockBanner'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    count: document.getElementById('count'),
    counterChip: document.getElementById('counterChip'),
    resetBtn: document.getElementById('resetCount'),
    intervalInput: document.getElementById('intervalInput'),
    intervalMinus: document.getElementById('intervalMinus'),
    intervalPlus: document.getElementById('intervalPlus'),
    intervalUnit: document.getElementById('intervalUnit')
  };

  /* ---------- Persistence ---------- */
  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && typeof data === 'object') return data;
      }
    } catch (_) {}

    /* Preserve the tap counter from older versions of the app. */
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || 'null');
      if (legacy && typeof legacy === 'object') {
        return { count: legacy.count };
      }
    } catch (_) {}

    return {};
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ countsVersion: COUNTS_VERSION, counts, intervalMinutes, muted }));
    } catch (_) {
      /* Storage may be unavailable (private mode / file restrictions). */
    }
  }

  function clampMinutes(value) {
    return Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, Math.round(value)));
  }

  function normalizeCount(value) {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }

  /* Every dhikr has its own tap count. A single count saved by an older
     version of the app is kept as the count of the first dhikr. Saved arrays
     from before the removed dhikr need remapping: 9 entries meant the last
     dhikr was at index 8 (now index 7), while 8 entries predate it. */
  function loadCounts(data) {
    if (!Array.isArray(data.counts)) {
      return adhkar.map((_, index) => (index === 0 ? normalizeCount(data.count) : 0));
    }

    const savedCounts = data.counts;
    const currentLayout = data.countsVersion === COUNTS_VERSION;

    return adhkar.map((_, index) => {
      if (currentLayout) return normalizeCount(savedCounts[index]);
      if (index < 7) return normalizeCount(savedCounts[index]);
      return savedCounts.length >= 9 ? normalizeCount(savedCounts[8]) : 0;
    });
  }

  const saved = loadSaved();
  let counts = loadCounts(saved);
  let intervalMinutes = Number.isFinite(Number(saved.intervalMinutes)) && saved.intervalMinutes !== null && saved.intervalMinutes !== ''
    ? clampMinutes(Number(saved.intervalMinutes))
    : DEFAULT_INTERVAL_MINUTES;
  let muted = saved.muted === true;
  let intervalMs = intervalMinutes * 60 * 1000;

  /* ---------- State ---------- */
  let running = false;
  let speaking = false;
  let audioUnlocked = false;
  let currentIndex = 0;
  let nextReminderAt = 0;
  let remainingMs = intervalMs;
  let intervalId = null;
  let speakTimeoutId = null;
  let pulseTimeoutId = null;
  let audioCtx = null;
  let currentAudio = null;
  let keepAliveAudio = null;
  let mediaSessionReady = false;
  let deferredInstallPrompt = null;

  /* ---------- Audio helpers ---------- */
  function getAudioContext() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function unlockAudio() {
    if (audioUnlocked) return;

    audioUnlocked = true;
    const ctx = getAudioContext();
    if (ctx) {
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
      } catch (_) {}
    }

    /* The silent keep-alive track needs the same gesture as the audible sounds. */
    startKeepAlive();

    /* Defer UI changes so the current click finishes before the banner hides. */
    setTimeout(() => {
      if (!audioUnlocked) return;
      updateAudioHint();
      renderStatus();
    }, 0);
  }

  ['pointerdown', 'keydown', 'touchstart'].forEach((eventName) => {
    document.addEventListener(eventName, unlockAudio, { passive: true });
  });

  function setSpeaking(value) {
    if (speaking === value) return;
    speaking = value;
    renderStatus();
  }

  function playChime() {
    if (muted) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + i * 0.2;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.7);
      });
    } catch (_) {}
  }

  function playTick() {
    if (muted) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.06);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.07, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch (_) {}
  }

  /* ---------- Optional custom voice playback ----------
     The app looks for audio/0.mp3 ... audio/8.mp3; a dhikr can point to a
     specific clip with audioIndex (audio/7.mp3 is kept but no longer used).
     If a file isn't there, the reminder simply stays visual + chime. */
  function stopAudioOnly() {
    if (!currentAudio) return;
    const audio = currentAudio;
    currentAudio = null;
    audio.onplaying = null;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch (_) {}
  }

  function stopCurrentPlayback() {
    stopAudioOnly();
    if (speakTimeoutId) {
      clearTimeout(speakTimeoutId);
      speakTimeoutId = null;
    }
  }

  function playDhikrVoice(index) {
    stopCurrentPlayback();
    if (muted) return;

    const item = adhkar[index];
    const audioIndex = item && Number.isInteger(item.audioIndex) ? item.audioIndex : index;
    const audio = new Audio('audio/' + audioIndex + '.mp3');
    audio.preload = 'auto';
    currentAudio = audio;

    let finished = false;

    const release = () => {
      if (finished || currentAudio !== audio) return false;
      finished = true;
      currentAudio = null;
      return true;
    };

    const finish = () => {
      if (release()) setSpeaking(false);
    };

    audio.onplaying = () => {
      if (currentAudio !== audio) return;
      if (!audioUnlocked) {
        audioUnlocked = true;
        updateAudioHint();
        renderStatus();
      }
      setSpeaking(true);
    };

    audio.onended = finish;
    audio.onerror = finish;

    let playPromise;
    try {
      playPromise = audio.play();
    } catch (_) {
      finish();
      return;
    }

    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.catch((err) => {
        if (finished || currentAudio !== audio) return;
        release();
        if (err && err.name === 'NotAllowedError') {
          audioUnlocked = false;
        }
        setSpeaking(false);
        updateAudioHint();
        renderStatus();
      });
    }
  }

  /* ---------- Background keep-alive (best effort) ----------
     While a reminder is running and audio has been unlocked, loop a track of
     digital silence. Chrome then treats the page as playing media, so it does
     not freeze or heavily throttle the countdown when the app is in the
     background or the screen is off. The track makes no sound. Closing or
     swiping the app away still stops everything. */
  function setupMediaSession() {
    if (mediaSessionReady || !('mediaSession' in navigator)) return;
    mediaSessionReady = true;

    try {
      if (typeof MediaMetadata === 'function') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'صَلِّ على الحبيب ﷺ',
          artist: 'تذكير بالصلاة على النبي',
          artwork: [
            {
              src: new URL('assets/icon-192.png', location.href).href,
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: new URL('assets/icon-512.png', location.href).href,
              sizes: '512x512',
              type: 'image/png'
            }
          ]
        });
      }
    } catch (_) {}

    const setHandler = (action, handler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch (_) {}
    };

    setHandler('play', () => {
      unlockAudio();
      if (!running) startReminder();
      startKeepAlive();
    });
    setHandler('pause', () => stopReminder());
    setHandler('stop', () => stopReminder());
  }

  function setMediaPlaybackState(state) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch (_) {}
  }

  function ensureKeepAliveAudio() {
    if (keepAliveAudio) return keepAliveAudio;

    try {
      const audio = new Audio(KEEPALIVE_SRC);
      audio.loop = true;
      audio.preload = 'auto';
      audio.setAttribute('playsinline', '');
      keepAliveAudio = audio;
    } catch (_) {
      keepAliveAudio = null;
    }
    return keepAliveAudio;
  }

  function startKeepAlive() {
    if (!running || !audioUnlocked) return;

    setupMediaSession();
    const audio = ensureKeepAliveAudio();
    if (!audio) return;

    if (!audio.paused) {
      setMediaPlaybackState('playing');
      return;
    }

    let playPromise;
    try {
      playPromise = audio.play();
    } catch (_) {
      setMediaPlaybackState('none');
      return;
    }

    setMediaPlaybackState('playing');

    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.catch((err) => {
        setMediaPlaybackState('none');
        /* Autoplay is still blocked: ask for a tap again on the next gesture. */
        if (err && err.name === 'NotAllowedError' && audioUnlocked) {
          audioUnlocked = false;
          updateAudioHint();
          renderStatus();
        }
      });
    }
  }

  function stopKeepAlive() {
    setMediaPlaybackState('none');
    if (!keepAliveAudio) return;

    try {
      keepAliveAudio.pause();
      keepAliveAudio.currentTime = 0;
    } catch (_) {}
  }

  /* ---------- Rendering ---------- */
  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function formatTime(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
      return pad(hours) + ':' + pad(minutes) + ':' + pad(seconds);
    }
    return pad(minutes) + ':' + pad(seconds);
  }

  function minutesUnit(minutes) {
    if (minutes === 1) return 'دقيقة';
    if (minutes === 2) return 'دقيقتين';
    if (minutes >= 3 && minutes <= 10) return 'دقائق';
    return 'دقيقة';
  }

  function intervalEvery() {
    const m = intervalMinutes;
    if (m === 60) return 'كل ساعة';
    if (m === 120) return 'كل ساعتين';
    if (m % 60 === 0 && m >= 180) return 'كل ' + (m / 60) + ' ساعة';
    if (m === 1) return 'كل دقيقة';
    if (m === 2) return 'كل دقيقتين';
    if (m >= 3 && m <= 10) return 'كل ' + m + ' دقائق';
    return 'كل ' + m + ' دقيقة';
  }

  function intervalLabel() {
    return 'تذكير ' + intervalEvery();
  }

  /* Grow the field with its digits so 4-digit durations (e.g. 1440) never clip. */
  function sizeIntervalInput(text) {
    const digits = Math.max(1, String(text).length);
    els.intervalInput.style.width = 'calc(' + digits + 'ch + 16px)';
  }

  function renderIntervalPicker() {
    const value = String(intervalMinutes);
    els.intervalInput.value = value;
    sizeIntervalInput(value);
    els.intervalUnit.textContent = minutesUnit(intervalMinutes);
  }

  /* Reset the countdown to the newly chosen duration. */
  function applyInterval(minutes) {
    intervalMinutes = clampMinutes(minutes);
    intervalMs = intervalMinutes * 60 * 1000;

    if (running) {
      nextReminderAt = Date.now() + intervalMs;
    }
    remainingMs = intervalMs;

    renderIntervalPicker();
    saveState();
    renderTimer();
    renderStatus();
  }

  function commitIntervalInput() {
    const parsed = Number(els.intervalInput.value);
    applyInterval(Number.isFinite(parsed) && els.intervalInput.value !== '' ? parsed : intervalMinutes);
  }

  function updateAudioHint() {
    els.unlockBanner.hidden = !(running && !audioUnlocked && !muted);
  }

  function renderTimer() {
    const timeText = formatTime(remainingMs);
    els.time.textContent = timeText;
    els.time.classList.toggle('is-long', timeText.length > 5);

    const progress = running ? 1 - remainingMs / intervalMs : 0;
    const clamped = Math.min(1, Math.max(0, progress));
    els.ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * clamped);

    els.timerWrap.classList.toggle('is-running', running);
    els.timerLabel.textContent = running ? 'حتى التذكير القادم' : intervalLabel();
    document.title = running
      ? timeText + ' • صَلِّ على الحبيب'
      : 'صَلِّ على الحبيب ﷺ';
  }

  function renderStatus() {
    els.status.classList.toggle('is-running', running && audioUnlocked && !muted);
    els.status.classList.toggle('is-locked', running && !audioUnlocked && !muted);
    els.status.classList.toggle('is-speaking', speaking);
    els.status.classList.toggle('is-muted', muted && !speaking);

    if (speaking) {
      els.statusText.textContent = 'جارٍ تشغيل التذكير الصوتي الآن…';
    } else if (running && muted) {
      els.statusText.textContent = 'التذكير مُفعَّل ' + intervalEvery() + ' — الصوت مكتوم';
    } else if (running) {
      els.statusText.textContent = audioUnlocked
        ? 'التذكير مُفعَّل ' + intervalEvery()
        : 'التذكير يعمل — اضغط لتفعيل الصوت';
    } else if (muted) {
      els.statusText.textContent = 'التذكير متوقف — الصوت مكتوم';
    } else {
      els.statusText.textContent = 'التذكير متوقف';
    }

    updateAudioHint();
  }

  function renderMute() {
    els.muteBtn.classList.toggle('is-muted', muted);
    els.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    els.muteBtn.title = muted ? 'تشغيل الصوت' : 'كتم الصوت';
    els.muteLabel.textContent = muted ? 'تشغيل الصوت' : 'كتم الصوت';
  }

  function setMuted(value) {
    const next = Boolean(value);
    if (muted === next) return;

    muted = next;

    if (muted) {
      stopCurrentPlayback();
      setSpeaking(false);
    }

    saveState();
    renderMute();
    renderStatus();
  }

  function currentCount() {
    return counts[currentIndex] || 0;
  }

  function renderCount(bump) {
    els.count.textContent = String(currentCount());
    if (!bump) return;

    els.counterChip.classList.remove('is-bumped');
    void els.counterChip.offsetWidth;
    els.counterChip.classList.add('is-bumped');
  }

  function renderDhikr(animate) {
    const item = adhkar[currentIndex];
    els.dhikr.textContent = item.text;

    if (item.source) {
      els.source.textContent = item.source;
      els.source.hidden = false;
    } else {
      els.source.textContent = '';
      els.source.hidden = true;
    }

    if (animate) {
      els.dhikr.classList.remove('is-new');
      void els.dhikr.offsetWidth;
      els.dhikr.classList.add('is-new');
    }
  }

  function pulseRing() {
    els.timerWrap.classList.remove('is-ringing');
    void els.timerWrap.offsetWidth;
    els.timerWrap.classList.add('is-ringing');

    if (pulseTimeoutId) clearTimeout(pulseTimeoutId);
    pulseTimeoutId = setTimeout(() => {
      els.timerWrap.classList.remove('is-ringing');
      pulseTimeoutId = null;
    }, 1200);
  }

  /* ---------- Reminder logic ---------- */
  function showNextDhikr(animate) {
    currentIndex = (currentIndex + 1) % adhkar.length;
    renderDhikr(animate !== false);
    /* Show the count that belongs to the dhikr now on screen. */
    renderCount(false);
  }

  function fireReminder() {
    if (!running) return;

    /* The visual reminder always advances, even when the sound is muted. */
    showNextDhikr(true);
    pulseRing();

    if (muted) {
      stopCurrentPlayback();
      setSpeaking(false);
      return;
    }

    playChime();

    if (speakTimeoutId) clearTimeout(speakTimeoutId);
    const indexToPlay = currentIndex;

    speakTimeoutId = setTimeout(() => {
      speakTimeoutId = null;
      if (running && !muted) playDhikrVoice(indexToPlay);
    }, 420);
  }

  function tick() {
    if (!running) return;

    const now = Date.now();
    remainingMs = nextReminderAt - now;

    if (remainingMs <= 0) {
      nextReminderAt = now + intervalMs;
      remainingMs = intervalMs;
      fireReminder();
    }

    renderTimer();
  }

  function startReminder() {
    if (running) return;

    running = true;
    nextReminderAt = Date.now() + intervalMs;
    remainingMs = intervalMs;
    intervalId = setInterval(tick, 250);
    startKeepAlive();

    els.toggleBtn.classList.add('is-running');
    els.toggleBtn.setAttribute('aria-pressed', 'true');
    els.toggleLabel.textContent = 'إيقاف التذكير';

    renderTimer();
    renderStatus();
  }

  function stopReminder() {
    if (!running) return;

    running = false;
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    remainingMs = intervalMs;
    nextReminderAt = 0;
    stopCurrentPlayback();
    stopKeepAlive();
    setSpeaking(false);

    els.toggleBtn.classList.remove('is-running');
    els.toggleBtn.setAttribute('aria-pressed', 'false');
    els.toggleLabel.textContent = 'تشغيل التذكير';

    renderTimer();
    renderStatus();
  }

  /* ---------- Tap feedback ---------- */
  function spawnTapFeedback(container, event) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const rect = container.getBoundingClientRect();
    let x = rect.width / 2;
    let y = rect.height / 2;

    if (event && typeof event.clientX === 'number' && (event.clientX !== 0 || event.clientY !== 0)) {
      x = Math.min(Math.max(event.clientX - rect.left, 12), rect.width - 12);
      y = Math.min(Math.max(event.clientY - rect.top, 12), rect.height - 12);
    }

    const pop = document.createElement('span');
    pop.className = 'tap-pop';
    pop.textContent = '+1';
    pop.setAttribute('aria-hidden', 'true');
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
    container.appendChild(pop);

    setTimeout(() => pop.remove(), 800);
  }

  /* Tapping the circle or the button below counts the dhikr on screen.
     Each dhikr keeps its own count, so switching dhikr never mixes them. */
  function incrementCurrentCount(container, event) {
    counts[currentIndex] = currentCount() + 1;
    saveState();
    renderCount(true);

    if (navigator.vibrate) {
      try {
        navigator.vibrate(12);
      } catch (_) {}
    }

    playTick();
    spawnTapFeedback(container, event);
  }

  /* ---------- Events ---------- */
  els.toggleBtn.addEventListener('click', () => {
    if (running) {
      stopReminder();
    } else {
      startReminder();
    }
  });

  els.nextBtn.addEventListener('click', () => {
    showNextDhikr(true);
  });

  els.muteBtn.addEventListener('click', () => {
    setMuted(!muted);
  });

  els.intervalMinus.addEventListener('click', () => {
    applyInterval(intervalMinutes - 1);
  });

  els.intervalPlus.addEventListener('click', () => {
    applyInterval(intervalMinutes + 1);
  });

  els.intervalInput.addEventListener('input', () => sizeIntervalInput(els.intervalInput.value));
  els.intervalInput.addEventListener('change', commitIntervalInput);
  els.intervalInput.addEventListener('blur', commitIntervalInput);
  els.intervalInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitIntervalInput();
      els.intervalInput.blur();
    }
  });

  /* Act on pointerdown/keydown so the banner's own action still fires even
     though it hides itself as soon as the audio becomes unlocked. */
  const activateUnlockBanner = () => {
    unlockAudio();
    playChime();
    playDhikrVoice(currentIndex);
  };

  els.unlockBanner.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    activateUnlockBanner();
  });

  els.unlockBanner.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activateUnlockBanner();
    }
  });

  els.tapBtn.addEventListener('click', (event) => {
    incrementCurrentCount(els.tapBtn, event);
  });

  els.timerWrap.addEventListener('click', (event) => {
    incrementCurrentCount(els.timerWrap, event);
  });

  els.timerWrap.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      incrementCurrentCount(els.timerWrap, event);
    }
  });

  els.resetBtn.addEventListener('click', () => {
    counts[currentIndex] = 0;
    saveState();
    renderCount(false);
  });

  /* Catch up on the countdown (and fire an overdue reminder) when the app
     comes back to the foreground after the browser throttled its timers.
     Also make sure the silent keep-alive track is still playing. */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    tick();
    startKeepAlive();
  });

  window.addEventListener('beforeunload', () => {
    stopCurrentPlayback();
    stopKeepAlive();
  });

  /* ---------- Install prompt (Chrome / Edge) ---------- */
  function isStandaloneDisplay() {
    return Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
  }

  function refreshInstallButton() {
    els.installBtn.hidden = !deferredInstallPrompt || isStandaloneDisplay();
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    refreshInstallButton();
  });

  els.installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    els.installBtn.hidden = true;

    try {
      promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (_) {}
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    els.installBtn.hidden = true;
  });

  /* Apply the non-blocking Google Fonts stylesheet once it has loaded.
     Kept in JS (not an inline onload handler) so the page can use a strict CSP. */
  function activateFontStylesheet() {
    const link = document.getElementById('fontStylesheet');
    if (!link) return;

    const apply = () => {
      link.media = 'all';
    };

    if (link.sheet) {
      apply();
    } else {
      link.addEventListener('load', apply, { once: true });
    }
  }

  /* ---------- Service worker (offline support; needs HTTPS or localhost) ---------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').catch(() => {
      /* file:// or an insecure origin: the app still works without the worker. */
    });
  }

  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }

  /* ---------- Init ---------- */
  activateFontStylesheet();
  setupMediaSession();
  renderMute();
  els.ring.style.strokeDasharray = String(RING_CIRCUMFERENCE.toFixed(2));
  renderIntervalPicker();
  renderDhikr(false);
  renderCount(false);

  /* Reminder is ON by default every time the app opens. */
  startReminder();
})();
