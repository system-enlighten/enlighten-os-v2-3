export const TDS_RECEIVABLE='TDS Receivable';

export function tdsRateBasisPoints(value){
 const rate=String(value??'').trim();
 if(!/^\d{1,3}(?:\.\d{1,2})?$/.test(rate))return null;
 const basisPoints=Math.round(Number(rate)*100);
 return basisPoints>0&&basisPoints<=10000?basisPoints:null;
}

export function expectedInvoiceTds(invoice){
 const {amount,tdsMode,tdsBasisPoints}=invoice;
 if(tdsMode!=='expected'||!Number.isSafeInteger(amount)||amount<=0||
    !Number.isInteger(tdsBasisPoints)||tdsBasisPoints<1||tdsBasisPoints>10000)return 0;
 return Number((BigInt(amount)*BigInt(tdsBasisPoints)+5000n)/10000n);
}

export function receiptSettlementAmount(receipt){
 return (Number(receipt.amount)||0)+(Number(receipt.tdsAmount)||0);
}
