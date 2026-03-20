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

// --- Schedule Builder ---

function onScheduleTypeChange() {
  const type = document.getElementById('scheduleType').value;
  document.getElementById('minutesGroup').style.display = type === 'minutes' ? '' : 'none';
  document.getElementById('hoursGroup').style.display = type === 'hours' ? '' : 'none';
  document.getElementById('daysGroup').style.display = type === 'days' ? '' : 'none';
}

function buildCronExpression() {
  const type = document.getElementById('scheduleType').value;
  if (type === 'minutes') {
    const val = document.getElementById('scheduleMinutes').value;
    return `*/${val} * * * *`;
  }
  if (type === 'hours') {
    const val = document.getElementById('scheduleHours').value;
    return `0 */${val} * * *`;
  }
  // days
  const checked = Array.from(document.querySelectorAll('input[name="scheduleDays"]:checked'))
    .map(cb => cb.value);
  const days = checked.length > 0 ? checked.join(',') : '*';
  const time = document.getElementById('scheduleTime').value || '09:00';
  const [hh, mm] = time.split(':');
  return `${parseInt(mm)} ${parseInt(hh)} * * ${days}`;
}

function parseCronToUI(cron) {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return;
  const [min, hour, , , dow] = parts;

  // Check minutes pattern: */N * * * *
  if (min.startsWith('*/') && hour === '*' && dow === '*') {
    const val = min.replace('*/', '');
    document.getElementById('scheduleType').value = 'minutes';
    document.getElementById('scheduleMinutes').value = val;
    onScheduleTypeChange();
    return;
  }

  // Check hours pattern: 0 */N * * *
  if (min === '0' && hour.startsWith('*/') && dow === '*') {
    const val = hour.replace('*/', '');
    document.getElementById('scheduleType').value = 'hours';
    document.getElementById('scheduleHours').value = val;
    onScheduleTypeChange();
    return;
  }

  // Check days pattern: M H * * DOW
  if (dow !== '*') {
    document.getElementById('scheduleType').value = 'days';
    onScheduleTypeChange();
    const days = dow.split(',');
    document.querySelectorAll('input[name="scheduleDays"]').forEach(cb => {
      cb.checked = days.includes(cb.value);
    });
    const hh = hour.padStart(2, '0');
    const mm = min.padStart(2, '0');
    document.getElementById('scheduleTime').value = `${hh}:${mm}`;
    return;
  }

  // Fallback: treat as hours with default 6
  document.getElementById('scheduleType').value = 'hours';
  document.getElementById('scheduleHours').value = '6';
  onScheduleTypeChange();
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
  const scheduleType = document.getElementById('scheduleType');
  if (cronInput && scheduleType) {
    parseCronToUI(cronInput.value);
    initFormDropdowns();
  }
  // Convert cron to human-readable on detail pages
  document.querySelectorAll('.schedule-display').forEach(el => {
    el.textContent = cronToHuman(el.dataset.cron);
  });
})();
