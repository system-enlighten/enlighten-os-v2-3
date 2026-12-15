const excludedHeads = new Set([
  'IDFC', 'Cash', 'Kotak', 'Intercompany Clearing', 'Accounts Receivable', 'Employee Advances',
]);

export function paymentHeadNames(chart) {
  return chart.map(([name]) => name).filter(name => !excludedHeads.has(name));
}
