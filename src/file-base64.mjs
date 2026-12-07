function encodeBytesToBase64(bytes) {
  if (!bytes.length) throw new Error('The selected file is empty.');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function withTimeout(promise, timeoutMs, onTimeout) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(onTimeout()), timeoutMs);
    }),
  ]);
}

function readViaFileReader(file, timeoutMs, timeoutError) {
  if (typeof FileReader === 'undefined') return Promise.reject(timeoutError());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const finish = fn => value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject)(timeoutError());
      try { reader.abort(); } catch {}
    }, timeoutMs);
    reader.onload = finish(() => {
      if (reader.result instanceof ArrayBuffer) {
        try { resolve(encodeBytesToBase64(new Uint8Array(reader.result))); }
        catch (err) { reject(err); }
        return;
      }
      const encoded = String(reader.result || '').split(',')[1] || '';
      if (!encoded) reject(new Error('The selected file is empty.'));
      else resolve(encoded);
    });
    reader.onerror = finish(() => reject(reader.error || new Error('Could not read the selected file.')));
    reader.onabort = finish(() => reject(new Error('File reading was aborted by the browser. Try moving the file to Downloads or using Chrome.')));
    if (typeof reader.readAsArrayBuffer === 'function') reader.readAsArrayBuffer(file);
    else reader.readAsDataURL(file);
  });
}

async function readViaObjectUrl(file, timeoutMs, timeoutError) {
  if (typeof URL?.createObjectURL !== 'function' || typeof fetch !== 'function') {
    throw timeoutError();
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const response = await withTimeout(fetch(objectUrl), timeoutMs, timeoutError);
    const buffer = await withTimeout(response.arrayBuffer(), timeoutMs, timeoutError);
    return encodeBytesToBase64(new Uint8Array(buffer));
  } finally {
    try { URL.revokeObjectURL(objectUrl); } catch {}
  }
}

/** Read a File into standard base64 using Safari-safe multi-strategy fallbacks. */
export async function readFileAsBase64(file, timeoutMs = 10000) {
  if (!file) throw new Error('Choose a file to read.');
  if (typeof file.size === 'number' && file.size === 0) throw new Error('The selected file is empty.');
  const timeoutError = () => new Error(
    'Safari could not read the selected file in time. Save a local copy (outside iCloud Drive) or use Chrome, then try again.'
  );
  let lastError;
  if (typeof file.arrayBuffer === 'function') {
    try {
      const buffer = await withTimeout(file.arrayBuffer(), timeoutMs, timeoutError);
      return encodeBytesToBase64(new Uint8Array(buffer));
    } catch (err) {
      if (/empty/.test(err?.message || '')) throw err;
      lastError = err;
    }
  }
  if (typeof FileReader !== 'undefined') {
    try {
      return await readViaFileReader(file, timeoutMs, timeoutError);
    } catch (err) {
      if (/empty/.test(err?.message || '')) throw err;
      lastError = err;
    }
  }
  try {
    return await readViaObjectUrl(file, timeoutMs, timeoutError);
  } catch (err) {
    if (/empty/.test(err?.message || '')) throw err;
    throw lastError || err;
  }
}
