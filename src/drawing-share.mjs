export async function drawingShareQr(issueId,origin=window.location.origin){
 const link=new URL('/',origin);
 link.searchParams.set('drawing',issueId);
 const {default:QRCode}=await import('qrcode');
 return {url:link.href,image:await QRCode.toDataURL(link.href,{width:240,margin:2})};
}
