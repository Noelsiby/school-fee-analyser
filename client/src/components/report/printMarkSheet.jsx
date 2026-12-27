/** Make the class mark sheet PDF in the browser, then print it or save it. */
async function makeBlob(props) {
  const [{ pdf }, { default: MarkSheetDocument }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./MarkSheetDocument'),
  ]);
  return pdf(<MarkSheetDocument {...props} />).toBlob();
}

export async function printMarkSheet(props) {
  const url = URL.createObjectURL(await makeBlob(props));
  const frame = Object.assign(document.createElement('iframe'), { src: url, title: 'Print mark sheet' });
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch {
      window.open(url, '_blank'); // can't print from a frame: open the PDF and print from there
    }
    setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120000);
  };
  document.body.appendChild(frame);
}

export async function downloadMarkSheet(props) {
  const url = URL.createObjectURL(await makeBlob(props));
  const safe = `${props.exam.name}_${props.classes.length === 1 ? props.classes[0].className : 'all_classes'}`
    .replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_');
  const a = Object.assign(document.createElement('a'), { href: url, download: `${safe}_Results.pdf` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
