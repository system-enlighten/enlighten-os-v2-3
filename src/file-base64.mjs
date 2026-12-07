function encodeBytesToBase64(bytes) {
  if (!bytes.length) throw new Error('The selected file is empty.');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function readViaFileReader(file, timeoutMs, timeoutError) {
  if (typeof FileReader === 'undefined') return Promise.reject(timeoutError());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const timer = setTimeout(() => {
      try { reader.abort(); } catch {}
      reject(timeoutError());
    }, timeoutMs);
    const done = fn => value => { clearTimeout(timer); fn(value); };
    reader.onload = done(() => {
      const encoded = String(reader.result || '').split(',')[1] || '';
      if (!encoded) reject(new Error('The selected file is empty.'));
      else resolve(encoded);
    });
    reader.onerror = done(() => reject(reader.error || new Error('Could not read the selected file.')));
    reader.onabort = done(() => reject(new Error('File reading was aborted.')));
    reader.readAsDataURL(file);
  });
}

/** Read a File into standard base64 with Safari/WebKit arrayBuffer -> FileReader fallback. */
export async function readFileAsBase64(file, timeoutMs = 20000) {
  if (!file) throw new Error('Choose a file to read.');
  if (typeof file.size === 'number' && file.size === 0) throw new Error('The selected file is empty.');
  const timeoutError = () => new Error(
    'Could not read the selected file in time. If it is stored in iCloud Drive, download a local copy or try Chrome, then reselect it.'
  );
  if (typeof file.arrayBuffer === 'function') {
    try {
      const buffer = await Promise.race([
        file.arrayBuffer(),
        new Promise((_, reject) => setTimeout(() => reject(timeoutError()), timeoutMs)),
      ]);
      return encodeBytesToBase64(new Uint8Array(buffer));
    } catch (err) {
      if (typeof FileReader === 'undefined' || /empty/.test(err?.message || '')) throw err;
    }
  }
  return readViaFileReader(file, timeoutMs, timeoutError);
}
