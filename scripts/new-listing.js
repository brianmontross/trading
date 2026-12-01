// Adds a listing to the running demo's Long Island mock MLS. The MLS webhook
// pushes it to both apps, which match and email immediately.

const listing = {
  ListingKey: `LI-LIVE-${Date.now().toString(36)}`,
  ListingId: `LI${Math.floor(900000 + Math.random() * 99999)}`,
  ListAgentKey: 'LI-M0019', ListOfficeKey: 'LI-HLRE', // a Harbor Light Real Estate agent
  StandardStatus: 'Active',
  UnparsedAddress: '27 Sound View Dr', City: 'Huntington', CountyOrParish: 'Suffolk', StateOrProvince: 'NY', PostalCode: '11743', Country: 'US',
  Latitude: 40.8721, Longitude: -73.4301,
  ListPrice: 1_150_000, CurrencyCode: 'USD',
  BedroomsTotal: 4, BathroomsTotalInteger: 3, LivingArea: 2850, LivingAreaUnits: 'Square Feet', LotSizeSquareFeet: 14000,
  PropertyType: 'Residential', PropertySubType: 'Single Family Residence', YearBuilt: 2004,
  PoolPrivateYN: true, GarageYN: true, FireplaceYN: true, ViewYN: true, WaterfrontYN: false, BasementYN: true, CoolingYN: true,
  Media: [{ MediaCategory: 'Photo', MediaURL: 'https://picsum.photos/seed/soundview/640/400' }],
  PublicRemarks: 'Sun-filled colonial with pool and harbor views.',
};

const res = await fetch('http://localhost:4101/admin/Property', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(listing),
});
if (!res.ok) {
  console.error(`Failed (${res.status}). Is \`npm run demo\` running?`);
  process.exit(1);
}
console.log(`Listed ${listing.UnparsedAddress}, ${listing.City} – $${listing.ListPrice.toLocaleString()} (${listing.ListingKey}).`);
console.log('Check the Matches and Emails tabs on http://localhost:4000 and http://localhost:4001');
