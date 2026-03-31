// Toast notification
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// API helper
async function apiCall(url, method = 'GET', body = null) {
  const options = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) options.body = JSON.stringify(body);
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Trigger a monitoring run
async function triggerRun(siteId) {
  try {
    await apiCall(`/api/sites/${siteId}/trigger`, 'POST');
    showToast('Run triggered successfully');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Toggle site active/inactive
async function toggleSite(siteId) {
  try {
    const result = await apiCall(`/api/sites/${siteId}/toggle`, 'PUT');
    showToast(result.isActive ? 'Site activated' : 'Site paused');
    setTimeout(() => location.reload(), 500);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Delete site
async function deleteSite(siteId) {
  if (!confirm('Are you sure you want to delete this site and all its data?')) return;
  try {
    await apiCall(`/api/sites/${siteId}`, 'DELETE');
    showToast('Site deleted');
    setTimeout(() => location.href = '/', 500);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Set baseline from a run
async function setBaseline(siteId, runId, viewportLabel) {
  if (!confirm('Set this screenshot as the new baseline?')) return;
  try {
    await apiCall(`/api/baselines/site/${siteId}/from-run/${runId}`, 'POST', { viewportLabel });
    showToast('Baseline updated');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- Schedule Builder (Slider) ---

// Slider steps: index -> { cron, label, seconds }
const INTERVAL_STEPS = [
  { cron: '*/5 * * * *',  label: '5 minutes',    seconds: 300 },    // 0
  { cron: '*/30 * * * *', label: '30 minutes',   seconds: 1800 },   // 1
  { cron: '0 */1 * * *',  label: '1 hour',       seconds: 3600 },   // 2
  { cron: '0 */2 * * *',  label: '2 hours',      seconds: 7200 },   // 3
  { cron: '0 */6 * * *',  label: '6 hours',      seconds: 21600 },  // 4
  { cron: '0 */12 * * *', label: '12 hours',     seconds: 43200 },  // 5
  { cron: '0 0 * * *',    label: '24 hours',     seconds: 86400 },  // 6
  { cron: '0 0 */7 * *',  label: '1 week',       seconds: 604800 }, // 7
];

function onIntervalSliderChange(val) {
  const step = INTERVAL_STEPS[parseInt(val)];
  document.getElementById('intervalDisplay').textContent = step.label;
  updateSliderFill(val);
}

function updateSliderFill(val) {
  const slider = document.getElementById('intervalSlider');
  if (!slider) return;
  const max = parseInt(slider.max);
  const ratio = parseInt(val) / max;
  const trackWidth = slider.offsetWidth;
  const thumbRadius = 9;
  const centerPx = thumbRadius + ratio * (trackWidth - 2 * thumbRadius);
  const pct = (centerPx / trackWidth) * 100;
  slider.style.setProperty('--fill', pct + '%');
}

function alignTickLabels() {
  const slider = document.getElementById('intervalSlider');
  const ticks = document.querySelector('.interval-ticks');
  if (!slider || !ticks) return;
  const children = ticks.children;
  const max = parseInt(slider.max);
  const sliderWidth = slider.offsetWidth;
  const thumbRadius = 9;
  for (let i = 0; i < children.length; i++) {
    const pct = i / max;
    const centerPx = thumbRadius + pct * (sliderWidth - 2 * thumbRadius);
    children[i].style.position = 'absolute';
    children[i].style.left = centerPx + 'px';
    children[i].style.transform = 'translateX(-50%)';
  }
}

function buildCronExpression() {
  const slider = document.getElementById('intervalSlider');
  if (slider) {
    return INTERVAL_STEPS[parseInt(slider.value)].cron;
  }
  return '0 */6 * * *';
}

function parseCronToUI(cron) {
  const slider = document.getElementById('intervalSlider');
  if (!slider) return;

  const normalized = cron.trim();
  // Find matching step
  let bestIdx = 0; // default to 5 minutes
  for (let i = 0; i < INTERVAL_STEPS.length; i++) {
    if (INTERVAL_STEPS[i].cron === normalized) {
      bestIdx = i;
      break;
    }
  }

  // Fallback: parse cron and find closest by seconds
  if (bestIdx === 0 && INTERVAL_STEPS[0].cron !== normalized) {
    const parts = normalized.split(/\s+/);
    if (parts.length === 5) {
      const [min, hour] = parts;
      let seconds = 0;
      if (min.startsWith('*/') && hour === '*') {
        seconds = parseInt(min.replace('*/', '')) * 60;
      } else if (min === '0' && hour.startsWith('*/')) {
        seconds = parseInt(hour.replace('*/', '')) * 3600;
      } else if (min === '0' && hour === '0') {
        const dom = parts[2];
        if (dom.startsWith('*/')) {
          seconds = parseInt(dom.replace('*/', '')) * 86400;
        } else {
          seconds = 86400;
        }
      }
      if (seconds > 0) {
        let closest = 0;
        let minDiff = Infinity;
        for (let i = 0; i < INTERVAL_STEPS.length; i++) {
          const diff = Math.abs(INTERVAL_STEPS[i].seconds - seconds);
          if (diff < minDiff) { minDiff = diff; closest = i; }
        }
        bestIdx = closest;
      }
    }
  }

  slider.value = bestIdx;
  onIntervalSliderChange(bestIdx);
}

function cronToHuman(cron) {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min, hour, , , dow] = parts;

  if (min.startsWith('*/') && hour === '*') {
    return `Every ${min.replace('*/', '')} minutes`;
  }
  if (min === '0' && hour.startsWith('*/')) {
    const h = hour.replace('*/', '');
    return `Every ${h} hour${h === '1' ? '' : 's'}`;
  }
  const [, , dom] = parts;
  if (min === '0' && hour === '0' && dom.startsWith('*/')) {
    const d = parseInt(dom.replace('*/', ''));
    if (d === 7) return 'Every week';
    return `Every ${d} days`;
  }
  if (dow !== '*') {
    const dayNames = { '0': 'Sun', '1': 'Mon', '2': 'Tue', '3': 'Wed', '4': 'Thu', '5': 'Fri', '6': 'Sat' };
    const days = dow.split(',').map(d => dayNames[d] || d).join(', ');
    const hh = hour.padStart(2, '0');
    const mm = min.padStart(2, '0');
    return `${days} at ${hh}:${mm}`;
  }
  return cron;
}

// --- Recapture Baseline ---

async function recaptureBaseline(siteId) {
  if (!confirm('Take a fresh screenshot and set it as the new baseline for future comparisons?')) return;
  const btn = document.getElementById('recapture-btn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Capturing...';
  try {
    await apiCall(`/api/baselines/site/${siteId}/recapture`, 'POST');
    showToast('Baseline recaptured successfully');
    setTimeout(() => location.reload(), 500);
  } catch (err) {
    showToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

// Submit site form (create or update)
async function submitSiteForm(event, siteId) {
  event.preventDefault();
  const form = event.target;

  const cronExpression = buildCronExpression();

  const body = {
    name: form.name.value,
    url: form.url.value,
    cronExpression,
    timezone: form.timezone.value,
    diffThreshold: parseFloat(form.diffThreshold.value),
    pixelThreshold: parseFloat(form.pixelThreshold.value),
    waitBeforeCapture: parseInt(form.waitBeforeCapture.value),
    scrollForLazy: form.scrollForLazy.checked,
    dismissCookies: form.dismissCookies.checked,
    alertOnRecovery: form.alertOnRecovery.checked,
    alertEmails: form.alertEmails.value
      .split(',')
      .map(e => e.trim())
      .filter(e => e),
    maskSelectors: form.maskSelectors.value
      .split('\n')
      .map(s => s.trim())
      .filter(s => s),
    viewports: [{ width: 1920, height: 1080, label: 'desktop' }],
  };

  try {
    if (siteId) {
      await apiCall(`/api/sites/${siteId}`, 'PUT', body);
      showToast('Site updated');
      setTimeout(() => location.href = `/sites/${siteId}`, 500);
    } else {
      const result = await apiCall('/api/sites', 'POST', body);
      showToast('Site created');
      setTimeout(() => location.href = `/sites/${result.id}`, 500);
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Email settings
async function loadEmailSettings() {
  try {
    const settings = await apiCall('/api/settings/email');
    const fromEl = document.getElementById('fromEmail');
    const recipientsEl = document.getElementById('defaultRecipients');
    const messageEl = document.getElementById('customMessage');
    if (fromEl) fromEl.value = settings.fromEmail || '';
    if (recipientsEl) recipientsEl.value = (settings.defaultRecipients || []).join(', ');
    if (messageEl) messageEl.value = settings.customMessage || '';
  } catch (err) {
    // Settings page not loaded, ignore
  }
}

async function saveEmailSettings(event) {
  event.preventDefault();
  const fromEmail = document.getElementById('fromEmail').value;
  const recipientsRaw = document.getElementById('defaultRecipients').value;
  const customMessage = document.getElementById('customMessage').value;
  const defaultRecipients = recipientsRaw.split(',').map(e => e.trim()).filter(e => e);
  try {
    await apiCall('/api/settings/email', 'PUT', { fromEmail, defaultRecipients, customMessage });
    showToast('Email settings saved');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Send test email
async function sendTestEmail(event) {
  event.preventDefault();
  const email = document.getElementById('testEmail').value;
  try {
    await apiCall('/api/settings/test-email', 'POST', { to: email });
    showToast('Test email sent');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Image click to open full size
document.addEventListener('click', (e) => {
  if (e.target.matches('.comparison-panel img')) {
    window.open(e.target.src, '_blank');
  }
});

// Sync dropdown selects with hidden input values (for edit form)
function initFormDropdowns() {
  // Diff threshold dropdown
  const diffSelect = document.getElementById('diffThresholdSelect');
  const diffInput = document.getElementById('diffThreshold');
  if (diffSelect && diffInput) {
    const val = parseFloat(diffInput.value);
    const options = Array.from(diffSelect.options).map(o => parseFloat(o.value));
    // Find closest match
    const closest = options.reduce((prev, curr) =>
      Math.abs(curr - val) < Math.abs(prev - val) ? curr : prev
    );
    diffSelect.value = String(closest);
  }

  // Pixel threshold dropdown
  const pixelSelect = document.getElementById('pixelThresholdSelect');
  const pixelInput = document.getElementById('pixelThreshold');
  if (pixelSelect && pixelInput) {
    const val = parseFloat(pixelInput.value);
    const options = Array.from(pixelSelect.options).map(o => parseFloat(o.value));
    const closest = options.reduce((prev, curr) =>
      Math.abs(curr - val) < Math.abs(prev - val) ? curr : prev
    );
    pixelSelect.value = String(closest);
  }

  // Wait time dropdown
  const waitSelect = document.getElementById('waitBeforeCaptureSelect');
  const waitInput = document.getElementById('waitBeforeCapture');
  if (waitSelect && waitInput) {
    const val = parseInt(waitInput.value);
    const options = Array.from(waitSelect.options).map(o => parseInt(o.value));
    const closest = options.reduce((prev, curr) =>
      Math.abs(curr - val) < Math.abs(prev - val) ? curr : prev
    );
    waitSelect.value = String(closest);
  }
}

// Initialize schedule builder if on site form page
(function() {
  const cronInput = document.getElementById('cronExpression');
  const slider = document.getElementById('intervalSlider');
  if (cronInput && slider) {
    parseCronToUI(cronInput.value);
    alignTickLabels();
    initFormDropdowns();
    window.addEventListener('resize', () => { alignTickLabels(); updateSliderFill(slider.value); });
  }
  // Convert cron to human-readable on detail pages
  document.querySelectorAll('.schedule-display').forEach(el => {
    el.textContent = cronToHuman(el.dataset.cron);
  });
  // Load email settings on settings page
  if (document.getElementById('fromEmail')) {
    loadEmailSettings();
  }
})();
