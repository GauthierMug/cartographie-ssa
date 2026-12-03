/* ===========================================================================
 * login.js — Soumission du formulaire de connexion.
 * ======================================================================== */

const form = document.getElementById('login-form');
const errorEl = document.getElementById('login-error');
const btn = document.getElementById('login-btn');

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.hidden = true;
  btn.disabled = true;

  try {
    const res = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: form.username.value.trim(),
        password: form.password.value,
      }),
    });

    if (res.ok) {
      window.location.replace('/');
      return;
    }

    const body = await res.json().catch(() => ({}));
    showError(body.error || 'Connexion impossible.');
    form.password.value = '';
    form.password.focus();
  } catch {
    showError('Serveur injoignable.');
  } finally {
    btn.disabled = false;
  }
});
