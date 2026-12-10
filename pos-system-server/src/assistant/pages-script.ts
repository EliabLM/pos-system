/**
 * The script of the connect pages (`pages.ts`), served as a file of the API so
 * the CSP needs no inline script. It sends back the signed authorization
 * request (`oauth_query`) with each step and follows the URL Better Auth
 * answers: the next page or the assistant's callback.
 */
export const CONNECT_SCRIPT = `'use strict';
(function () {
  var oauthQuery = window.location.search.slice(1);
  var errorBox = function () { return document.querySelector('[data-error]'); };
  var showError = function (message) { errorBox().textContent = message || 'No se pudo continuar. Intenta de nuevo.'; };

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.message || data.detail || data.error_description || '');
        return data;
      });
    });
  }

  function follow(data) {
    if (data && data.url) { window.location.assign(data.url); return; }
    throw new Error('');
  }

  function busy(form, value) {
    Array.prototype.forEach.call(form.querySelectorAll('button'), function (button) { button.disabled = value; });
  }

  function run(form, work) {
    busy(form, true);
    errorBox().textContent = '';
    work().catch(function (error) { busy(form, false); showError(error.message); });
  }

  var steps = {
    login: function (form) {
      return post('/api/auth/sign-in/email', {
        email: form.email.value,
        password: form.password.value,
        oauth_query: oauthQuery
      }).then(follow);
    },
    organization: function (form) {
      var chosen = form.querySelector('input[name=organizationId]:checked');
      return post('/api/oauth/organization', { organizationId: chosen && chosen.value })
        .then(function () { return post('/api/auth/oauth2/continue', { postLogin: true, oauth_query: oauthQuery }); })
        .then(follow);
    },
    consent: function (form, accept) {
      var access = form.querySelector('input[name=access]:checked');
      var body = { accept: accept, oauth_query: oauthQuery };
      // Consultar: every requested scope except the one that writes.
      if (accept && access && access.value === 'read') {
        var requested = (new URLSearchParams(oauthQuery).get('scope') || '').split(' ');
        body.scope = requested.filter(function (scope) { return scope && scope !== 'pos:write'; }).join(' ');
      }
      return post('/api/auth/oauth2/consent', body).then(follow);
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.querySelector('form[data-step]');
    if (!form) return;
    var step = steps[form.getAttribute('data-step')];
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      run(form, function () { return step(form, true); });
    });
    var reject = form.querySelector('[data-reject]');
    if (reject) reject.addEventListener('click', function () { run(form, function () { return step(form, false); }); });
  });
})();
`;
