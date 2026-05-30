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

  const body = {
    name: form.name.value,
    url: form.url.value,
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

// Viewport result tab switching
function switchTab(btn, tabId) {
  const parent = btn.closest('.viewport-result');
  parent.querySelectorAll('.vr-tab').forEach(t => t.classList.remove('active'));
  parent.querySelectorAll('.vr-tab-content').forEach(c => c.style.display = 'none');
  btn.classList.add('active');
  document.getElementById(tabId).style.display = 'block';
}

// Load HTML diff on demand
async function loadHtmlDiff(runId, viewportLabel, containerId) {
  const container = document.getElementById(containerId);
  if (container.dataset.loaded) {
    container.style.display = container.style.display === 'none' ? 'block' : 'none';
    return;
  }
  container.style.display = 'block';
  container.innerHTML = '<p style="padding:12px;color:#666;">Loading diff...</p>';
  try {
    const data = await apiCall(`/api/runs/${runId}/viewport/${encodeURIComponent(viewportLabel)}/html-diff`);
    container.dataset.loaded = 'true';
    renderHtmlDiff(container, data.diff);
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">Failed to load diff: ${err.message}</div>`;
  }
}

function renderHtmlDiff(container, chunks) {
  let html = '';
  let lineNum = 1;
  const CONTEXT_LINES = 3;

  for (const chunk of chunks) {
    const lines = chunk.value.split('\n');
    // Remove trailing empty line from split
    if (lines[lines.length - 1] === '') lines.pop();

    if (chunk.type === 'unchanged' && lines.length > CONTEXT_LINES * 2 + 1) {
      // Show first N lines, collapse middle, show last N lines
      for (let i = 0; i < CONTEXT_LINES; i++) {
        html += diffLine(lineNum++, lines[i], 'unchanged');
      }
      const hidden = lines.length - CONTEXT_LINES * 2;
      html += `<div class="diff-collapsed">... ${hidden} unchanged lines hidden ...</div>`;
      lineNum += hidden;
      for (let i = lines.length - CONTEXT_LINES; i < lines.length; i++) {
        html += diffLine(lineNum++, lines[i], 'unchanged');
      }
    } else {
      for (const line of lines) {
        html += diffLine(chunk.type === 'unchanged' ? lineNum++ : (chunk.type === 'removed' ? lineNum++ : ''), line, chunk.type);
      }
    }
  }
  container.innerHTML = html;
}

function diffLine(num, content, type) {
  const prefix = type === 'added' ? '+' : type === 'removed' ? '-' : ' ';
  const escaped = (content || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div class="diff-line ${type}"><div class="diff-line-number">${num || ''}</div><div class="diff-line-content">${prefix} ${escaped}</div></div>`;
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

// Initialize page-specific scripts
(function() {
  // Initialize site form dropdowns if present
  if (document.getElementById('diffThreshold')) {
    initFormDropdowns();
  }
  // Load email settings on settings page
  if (document.getElementById('fromEmail')) {
    loadEmailSettings();
  }
})();
