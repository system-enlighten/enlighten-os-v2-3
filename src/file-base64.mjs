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
    reader.onabort = finish(() => reject(new Error('The browser stopped reading the file. Choose a local copy and try again.')));
    try {
      if (typeof reader.readAsDataURL === 'function') reader.readAsDataURL(file);
      else reader.readAsArrayBuffer(file);
    } catch (error) {
      finish(reject)(error);
    }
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

/** Start the native file reads while the file picker event still has access to the file. */
export async function readFileAsBase64(file, timeoutMs = 10000) {
  if (!file) throw new Error('Choose a file to read.');
  if (typeof file.size === 'number' && file.size === 0) throw new Error('The selected file is empty.');
  const timeoutError = () => new Error(
    'The browser could not read the selected file in time. Save a downloaded copy in Downloads and try again.'
  );
  const reads = [];
  if (typeof FileReader !== 'undefined') reads.push(readViaFileReader(file, timeoutMs, timeoutError));
  if (typeof file.arrayBuffer === 'function') {
    reads.push(withTimeout(Promise.resolve().then(() => file.arrayBuffer()), timeoutMs, timeoutError)
      .then(buffer => encodeBytesToBase64(new Uint8Array(buffer))));
  }
  let errors = [];
  try {
    return await Promise.any(reads);
  } catch (error) {
    errors = error.errors||[];
    const empty = errors.find(err => /empty/.test(err?.message || ''));
    if (empty) throw empty;
  }
  try {
    return await readViaObjectUrl(file, timeoutMs, timeoutError);
  } catch (err) {
    if (/empty/.test(err?.message || '')) throw err;
    throw errors.find(error=>error?.name==='NotReadableError')
      ? new Error('Download the catalogue to your device, then choose that local copy.')
      : errors[0] || err;
  }
}
