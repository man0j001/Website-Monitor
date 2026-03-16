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

// Submit site form (create or update)
async function submitSiteForm(event, siteId) {
  event.preventDefault();
  const form = event.target;

  const body = {
    name: form.name.value,
    url: form.url.value,
    cronExpression: form.cronExpression.value,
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
