// A body of POST /api/v1/shipment-requests as Modulus sends it (ShipmentRequestPayload), on the demonstration data set.
export const API_BODY = {
  sourceRef: 'modulus:CV-2026-0007', origin: 'spare_part', title: 'AF-2026-0041 · A — Mine de la Savane', modulusDeal: 'AF-2026-0041', modulusOffer: 'A',
  orderRef: 'PO-SAV-118', chronoNumber: 'SAV-212', customer: { code: 'MSAV', name: 'Mine de la Savane (fictive)' },
  to: { siteCode: 'mine-savane', name: 'Mine de la Savane', country: 'CI', city: 'Région centre' }, orderedOn: '2026-11-24', neededOn: '2026-12-15',
  description: '2 pc × ART-1001 Joint', items: [{ line: 1, article: 'ART-1001', designation: 'Joint', quantity: 2, unit: 'pc' }],
};
