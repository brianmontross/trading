// Optional MLS lookup through a RESO Web API feed (Bridge, Trestle, Spark,
// MLS Grid and most MLS vendors speak this). Set RESO_API_URL and
// RESO_TOKEN to turn it on; without them the app relies on the agent's
// pasted MLS sheet plus AI web research.
//
// RESO_API_URL example: https://api.bridgedataoutput.com/api/v2/OData/<dataset>
// The Property resource is appended automatically.

const FIELDS = {
  ListPrice: "price",
  BedroomsTotal: "beds",
  BathroomsTotalInteger: "baths",
  BathroomsFull: "bathsFull",
  BathroomsHalf: "bathsHalf",
  LivingArea: "sqft",
  YearBuilt: "yearBuilt",
  LotSizeAcres: "lotAcres",
  LotSizeSquareFeet: "lotSqft",
  PropertyType: "propertyType",
  PropertySubType: "propertySubType",
  ArchitecturalStyle: "style",
  PublicRemarks: "remarks",
  TaxAnnualAmount: "taxes",
  AssociationFee: "hoaFee",
  Heating: "heating",
  Cooling: "cooling",
  GarageSpaces: "garageSpaces",
  Basement: "basement",
  Flooring: "flooring",
  Appliances: "appliances",
  InteriorFeatures: "interiorFeatures",
  ExteriorFeatures: "exteriorFeatures",
  PoolFeatures: "pool",
  WaterfrontFeatures: "waterfront",
  ElementarySchool: "elementarySchool",
  MiddleOrJuniorSchool: "middleSchool",
  HighSchool: "highSchool",
  HighSchoolDistrict: "schoolDistrict",
  SubdivisionName: "subdivision",
  UnparsedAddress: "address",
  City: "city",
  StateOrProvince: "state",
  PostalCode: "zip",
  ListingId: "mls",
  StandardStatus: "status",
  OnMarketDate: "listDate",
};

export function mlsConfigured() {
  return !!(process.env.RESO_API_URL && process.env.RESO_TOKEN);
}

export async function lookupMls(mlsNumber) {
  if (!mlsConfigured() || !mlsNumber) return null;
  const id = String(mlsNumber).replace(/'/g, "''");
  const base = process.env.RESO_API_URL.replace(/\/+$/, "");
  const url = `${base}/Property?$filter=${encodeURIComponent(`ListingId eq '${id}'`)}&$top=1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.RESO_TOKEN}`, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`MLS feed returned ${res.status}`);
  const json = await res.json();
  const p = (json.value || json.bundle || [])[0];
  if (!p) return null;
  const facts = {};
  for (const [from, to] of Object.entries(FIELDS)) {
    const v = p[from];
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    facts[to] = Array.isArray(v) ? v.join(", ") : v;
  }
  return facts;
}

/** Plain-text version of the MLS facts for the AI prompt. */
export function mlsToText(facts) {
  if (!facts) return "";
  return Object.entries(facts).map(([k, v]) => `${k}: ${v}`).join("\n");
}
