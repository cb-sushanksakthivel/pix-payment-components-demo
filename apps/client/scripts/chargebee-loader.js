/**
 * Dynamically load chargebee.js for the selected environment.
 * Switching jsUrl mid-session requires a full page reload (Chargebee.init is once-per-page).
 */

let loadedUrl = null;
let loadPromise = null;

export function getLoadedJsUrl() {
  return loadedUrl;
}

export async function loadChargebeeJs(jsUrl) {
  if (!jsUrl) throw new Error("jsUrl is required");

  if (window.Chargebee && loadedUrl === jsUrl) {
    return window.Chargebee;
  }

  if (window.Chargebee && loadedUrl && loadedUrl !== jsUrl) {
    throw new Error(
      `chargebee.js already loaded from ${loadedUrl}. Reload the page to switch to ${jsUrl}.`,
    );
  }

  if (loadPromise && loadedUrl === jsUrl) return loadPromise;

  loadedUrl = jsUrl;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-cb-demo-js]`);
    if (existing && window.Chargebee) {
      resolve(window.Chargebee);
      return;
    }

    const script = document.createElement("script");
    script.src = jsUrl;
    script.async = true;
    script.dataset.cbDemoJs = "1";
    script.onload = () => {
      if (window.Chargebee) resolve(window.Chargebee);
      else reject(new Error("Chargebee global missing after script load"));
    };
    script.onerror = () =>
      reject(new Error(`Failed to load chargebee.js from ${jsUrl}`));
    document.head.appendChild(script);
  });

  return loadPromise;
}

export async function initChargebee({ site, publishableKey, domain, jsUrl }) {
  const Chargebee = await loadChargebeeJs(jsUrl);

  // Re-init is ignored after first init; getInstance returns the existing one.
  if (Chargebee.inited) {
    return Chargebee.getInstance();
  }

  return Chargebee.init({
    site,
    publishableKey,
    domain,
  });
}
