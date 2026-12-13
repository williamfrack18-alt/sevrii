/* Sevrii marketplace account bar (index, work): the customer's corner, like a
   big store — Cuenta (with a menu), Mis pedidos and Carrito. Signing in here is
   for the person who hires; sellers come in through "Ofrecer un servicio" /
   "Consigue trabajo" (and the menu's seller line). Fills <div id="acct-slot"
   data-lang="es|en" data-job="0|1">. */
(function () {
  var slot = document.getElementById('acct-slot');
  if (!slot) return;
  var en = slot.getAttribute('data-lang') === 'en';
  var job = slot.getAttribute('data-job') === '1';
  var T = en
    ? { hello: 'Hi, ', guest: 'Hello, sign in', account: 'Account', mine: 'My account', signIn: 'Sign in', newHere: 'New customer?', start: 'Start here', your: 'Your account', orders: 'My orders', cart: 'My cart', guarantee: 'Sevrii Guarantee', logout: 'Sign out', ordersTop: 'My', ordersBottom: 'orders', cartLabel: 'Cart', sell: job ? 'Looking for work?' : 'Do you sell on Sevrii?', sellLink: 'Go to your panel', panel: 'Go to my seller panel' }
    : { hello: 'Hola, ', guest: 'Hola, identifícate', account: 'Cuenta', mine: 'Mi cuenta', signIn: 'Identifícate', newHere: '¿Eres cliente nuevo?', start: 'Empieza aquí', your: 'Tu cuenta', orders: 'Mis pedidos', cart: 'Mi carrito', guarantee: 'Garantía Sevrii', logout: 'Cerrar sesión', ordersTop: 'Mis', ordersBottom: 'pedidos', cartLabel: 'Carrito', sell: job ? '¿Buscas trabajo?' : '¿Vendes en Sevrii?', sellLink: 'Entra a tu panel', panel: 'Ir a mi panel de vendedor' };

  var css = '' +
    '.sab{display:flex;align-items:center;gap:2px;color:#fff;font-family:inherit}' +
    '.sab a,.sab button{color:inherit;text-decoration:none;font:inherit}' +
    '.sab-box{position:relative}' +
    '.sab-btn,.sab-orders,.sab-cart{display:flex;align-items:center;gap:8px;height:40px;padding:0 12px;border:none;border-radius:999px;background:none;cursor:pointer;white-space:nowrap;font-size:14px;font-weight:500;color:rgba(255,255,255,.92);transition:background .15s ease}' +
    '.sab-btn:hover,.sab-orders:hover,.sab-cart:hover,.sab-box.open .sab-btn{background:rgba(255,255,255,.1);color:#fff}' +
    '.sab-ic{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.14);font-size:12px;font-weight:700;flex-shrink:0}' +
    '.sab-car{font-size:10px;opacity:.7;margin-left:-2px}' +
    '.sab-cart-ic{position:relative;display:flex}' +
    '.sab-n{position:absolute;top:-6px;right:-8px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#3ddc84;color:#04140a;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center}' +
    '.sab-menu{position:absolute;right:0;top:calc(100% + 8px);z-index:60;width:280px;background:#fff;color:#0a0a0a;border-radius:14px;box-shadow:0 18px 50px -12px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.06);padding:14px;display:flex;flex-direction:column;gap:10px;text-align:left}' +
    '.sab-menu[hidden]{display:none}' +
    '.sab-menu .sab-cta{display:flex;align-items:center;justify-content:center;height:40px;border-radius:999px;background:#0f3d26;color:#fff!important;font-weight:700;font-size:14px}' +
    '.sab-menu .sab-new{font-size:12.5px;color:#52525b;text-align:center}' +
    '.sab-menu .sab-new a{color:#15803d!important;font-weight:700;text-decoration:underline}' +
    '.sab-menu hr{border:none;border-top:1px solid #ececea;margin:2px 0}' +
    '.sab-menu strong{font-size:14px}' +
    '.sab-menu .sab-item{display:block;width:100%;text-align:left;background:none;border:none;padding:5px 0;font-size:14px;color:#27272a!important;cursor:pointer}' +
    '.sab-menu .sab-item:hover{color:#15803d!important;text-decoration:underline}' +
    '.sab-menu .sab-sell{font-size:12.5px;color:#52525b}' +
    '.sab-menu .sab-sell a{color:#15803d!important;font-weight:700}' +
    /* Language: a small pill set apart from the account corner by a thin line. */
    'header nav .lang-pill{display:flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.22);color:rgba(255,255,255,.8)!important;font-size:12.5px;font-weight:600;letter-spacing:.4px;position:relative;margin-left:12px;transition:border-color .15s ease,color .15s ease}' +
    'header nav .lang-pill:hover{border-color:rgba(255,255,255,.55);color:#fff!important}' +
    'header nav .lang-pill::before{content:"";position:absolute;left:-14px;top:4px;bottom:4px;width:1px;background:rgba(255,255,255,.18)}' +
    'header nav .nav-links a,header nav .btn{white-space:nowrap}' +
    'header nav .logo{flex-shrink:0;margin-right:12px}' +
    '@media (max-width:1440px){header nav .nav-links{gap:26px}}' +
    '@media (max-width:1280px){header nav .nav-links{gap:20px;font-size:13.5px}.sab-btn,.sab-orders,.sab-cart{padding:0 10px}}' +
    '@media (max-width:1180px){.sab-orders span,.sab-cart>span:last-child{display:none}}' +
    '@media (max-width:1100px){header nav .nav-links{display:none}}' +
    '@media (max-width:860px){.sab-lbl,.sab-car{display:none}.sab-btn{padding:0 7px}.sab-orders{display:none}header nav .lang-pill{margin-left:0;height:30px;padding:0 9px}header nav .lang-pill::before{display:none}header nav .nav-right{gap:8px!important}.sab-menu{position:fixed;left:16px;right:16px;top:64px;width:auto}}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  var USER = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
  var BOX = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>';
  var CART = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.7a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/></svg>';

  function render(me) {
    var c = me && me.customer;
    var n = (me && me.cart) || 0;
    var menu =
      (c ? '' : '<a class="sab-cta" href="/perfil">' + T.signIn + '</a><div class="sab-new">' + T.newHere + ' <a href="/perfil">' + T.start + '</a></div><hr>') +
      '<strong>' + T.your + '</strong>' +
      '<a class="sab-item" href="/perfil">' + T.mine + '</a>' +
      '<a class="sab-item" href="/perfil#pedidos">' + T.orders + '</a>' +
      '<a class="sab-item" href="/perfil#carrito">' + T.cart + (n ? ' (' + n + ')' : '') + '</a>' +
      '<a class="sab-item" href="/perfil#garantia">' + T.guarantee + '</a>' +
      (c ? '<button type="button" class="sab-item" data-out="1">' + T.logout + '</button>' : '') +
      '<hr>' +
      (me && me.seller
        ? '<div class="sab-sell"><a href="/dashboard">' + T.panel + ' →</a></div>'
        : '<div class="sab-sell">' + T.sell + ' <a href="/login">' + T.sellLink + '</a></div>');
    slot.innerHTML =
      '<div class="sab">' +
      '<div class="sab-box">' +
      '<button type="button" class="sab-btn" aria-haspopup="menu" aria-expanded="false">' +
      '<span class="sab-ic">' + (c ? esc((c.first || '?').charAt(0).toUpperCase()) : USER) + '</span>' +
      '<span class="sab-lbl">' + (c ? T.hello + esc(c.first) : T.account) + '</span><span class="sab-car" aria-hidden="true">▾</span>' +
      '</button>' +
      '<div class="sab-menu" role="menu" hidden>' + menu + '</div>' +
      '</div>' +
      '<a class="sab-orders" href="/perfil#pedidos" aria-label="' + T.orders + '">' + BOX + '<span>' + T.orders + '</span></a>' +
      '<a class="sab-cart" href="/perfil#carrito" aria-label="' + T.cartLabel + (n ? ' (' + n + ')' : '') + '"><span class="sab-cart-ic">' + CART + (n ? '<span class="sab-n">' + n + '</span>' : '') + '</span><span>' + T.cartLabel + '</span></a>' +
      '</div>';

    var box = slot.querySelector('.sab-box');
    var btn = slot.querySelector('.sab-btn');
    var m = slot.querySelector('.sab-menu');
    var hoveredAt = 0;
    function set(open) {
      m.hidden = !open;
      box.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    // Hover opens it with a mouse; a click right after the hover keeps it open;
    // a tap opens and closes it.
    box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { hoveredAt = Date.now(); set(true); } });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') set(false); });
    btn.addEventListener('click', function () { set(Date.now() - hoveredAt < 600 ? true : m.hidden); });
    document.addEventListener('mousedown', function (e) { if (!box.contains(e.target)) set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
    var out = slot.querySelector('[data-out]');
    if (out) out.addEventListener('click', function () {
      fetch('/api/cuenta', { method: 'POST', credentials: 'same-origin' }).catch(function () {}).then(function () { load(); });
    });
  }

  function load() {
    fetch('/api/cuenta', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(render)
      .catch(function () { render(null); });
  }
  render(null);
  load();
})();
