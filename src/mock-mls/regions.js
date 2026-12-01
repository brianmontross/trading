// Demo MLS markets. All contact details are fictional (.example domains,
// 555 numbers) so a demo can never email a real person.

export const REGIONS = {
  longisland: {
    name: 'Long Island MLS (demo)', country: 'US', currency: 'USD', areaUnit: 'sqft', state: 'NY', phone: '+1 631-555-',
    cities: [
      { city: 'Huntington', postalCode: '11743', county: 'Suffolk', lat: 40.8682, lng: -73.4257, ppsqm: 6200 },
      { city: 'Northport', postalCode: '11768', county: 'Suffolk', lat: 40.9009, lng: -73.3432, ppsqm: 6000 },
      { city: 'Garden City', postalCode: '11530', county: 'Nassau', lat: 40.7268, lng: -73.6343, ppsqm: 7500 },
      { city: 'Massapequa', postalCode: '11758', county: 'Nassau', lat: 40.6807, lng: -73.4743, ppsqm: 5200 },
      { city: 'Smithtown', postalCode: '11787', county: 'Suffolk', lat: 40.8559, lng: -73.2007, ppsqm: 5000 },
      { city: 'Port Washington', postalCode: '11050', county: 'Nassau', lat: 40.8257, lng: -73.6982, ppsqm: 8200 },
      { city: 'Babylon', postalCode: '11702', county: 'Suffolk', lat: 40.6957, lng: -73.3257, ppsqm: 4800 },
      { city: 'Patchogue', postalCode: '11772', county: 'Suffolk', lat: 40.7657, lng: -73.0151, ppsqm: 4300 },
    ],
    offices: [
      { key: 'LI-NSRG', name: 'North Shore Realty Group', domain: 'northshorerealty.example' },
      { key: 'LI-BHR', name: 'Bayside Homes Realty', domain: 'baysidehomes.example' },
      { key: 'LI-GCP', name: 'Gold Coast Properties', domain: 'goldcoastprops.example' },
      { key: 'LI-HLRE', name: 'Harbor Light Real Estate', domain: 'harborlight.example' },
    ],
    types: [['Residential', 'Single Family Residence', 0.65], ['Residential', 'Condominium', 0.2], ['Residential', 'Townhouse', 0.15]],
    streets: ['Main St', 'Oak Ln', 'Harbor Rd', 'Bay Ave', 'Park Pl', 'Woodbury Rd', 'Ocean Ave', 'Elm St', 'Sound View Dr', 'Maple Ave'],
  },
  london: {
    name: 'London Property Exchange (demo)', country: 'GB', currency: 'GBP', areaUnit: 'sqm', state: 'England', phone: '+44 20 7946 0',
    cities: [
      { city: 'Islington', postalCode: 'N1', county: 'Greater London', lat: 51.5362, lng: -0.1033, ppsqm: 11500 },
      { city: 'Clapham', postalCode: 'SW4', county: 'Greater London', lat: 51.4618, lng: -0.1384, ppsqm: 10000 },
      { city: 'Richmond', postalCode: 'TW9', county: 'Greater London', lat: 51.4613, lng: -0.3037, ppsqm: 9800 },
      { city: 'Hampstead', postalCode: 'NW3', county: 'Greater London', lat: 51.5557, lng: -0.1780, ppsqm: 14000 },
      { city: 'Greenwich', postalCode: 'SE10', county: 'Greater London', lat: 51.4826, lng: -0.0077, ppsqm: 8000 },
      { city: 'Wimbledon', postalCode: 'SW19', county: 'Greater London', lat: 51.4214, lng: -0.2064, ppsqm: 8800 },
    ],
    offices: [
      { key: 'LDN-THM', name: 'Thames & Mayfair Estates', domain: 'thamesmayfair.example' },
      { key: 'LDN-NHP', name: 'Northern Heights Property', domain: 'northernheights.example' },
      { key: 'LDN-SBH', name: 'Southbank Homes', domain: 'southbankhomes.example' },
    ],
    types: [['Residential', 'Flat', 0.5], ['Residential', 'Terraced', 0.3], ['Residential', 'Detached', 0.2]],
    streets: ['High Street', 'Church Road', 'Victoria Road', 'Station Road', 'Queens Road', 'The Avenue', 'Mill Lane', 'Park Road'],
  },
  toronto: {
    name: 'Greater Toronto MLS (demo)', country: 'CA', currency: 'CAD', areaUnit: 'sqft', state: 'ON', phone: '+1 416-555-',
    cities: [
      { city: 'Toronto', postalCode: 'M5V', county: 'Toronto', lat: 43.6426, lng: -79.3871, ppsqm: 11000 },
      { city: 'Oakville', postalCode: 'L6J', county: 'Halton', lat: 43.4675, lng: -79.6877, ppsqm: 9500 },
      { city: 'Markham', postalCode: 'L3R', county: 'York', lat: 43.8561, lng: -79.3370, ppsqm: 8500 },
      { city: 'Mississauga', postalCode: 'L5B', county: 'Peel', lat: 43.5890, lng: -79.6441, ppsqm: 8000 },
    ],
    offices: [
      { key: 'TOR-LKS', name: 'Lakeshore Realty Inc.', domain: 'lakeshorerealty.example' },
      { key: 'TOR-MPL', name: 'Maple Leaf Homes Brokerage', domain: 'mapleleafhomes.example' },
    ],
    types: [['Residential', 'Single Family Residence', 0.45], ['Residential', 'Condominium', 0.4], ['Residential', 'Townhouse', 0.15]],
    streets: ['King St W', 'Queen St E', 'Lakeshore Blvd', 'Yonge St', 'Bloor St', 'Dundas St', 'Bathurst St'],
  },
  costadelsol: {
    name: 'Costa del Sol MLS (demo)', country: 'ES', currency: 'EUR', areaUnit: 'sqm', state: 'Andalusia', phone: '+34 952 555 ',
    cities: [
      { city: 'Marbella', postalCode: '29660', county: 'Málaga', lat: 36.5101, lng: -4.8825, ppsqm: 5200 },
      { city: 'Estepona', postalCode: '29680', county: 'Málaga', lat: 36.4277, lng: -5.1449, ppsqm: 3600 },
      { city: 'Benahavís', postalCode: '29679', county: 'Málaga', lat: 36.5236, lng: -5.0461, ppsqm: 4800 },
      { city: 'Mijas', postalCode: '29650', county: 'Málaga', lat: 36.5958, lng: -4.6374, ppsqm: 3100 },
    ],
    offices: [
      { key: 'CDS-SOL', name: 'Sol Coast Properties', domain: 'solcoast.example' },
      { key: 'CDS-AND', name: 'Andalucía Prime Homes', domain: 'andaluciaprime.example' },
    ],
    types: [['Residential', 'Villa', 0.45], ['Residential', 'Apartment', 0.4], ['Residential', 'Townhouse', 0.15]],
    streets: ['Calle Real', 'Avenida del Mar', 'Calle Málaga', 'Paseo Marítimo', 'Calle Sol', 'Urb. Los Naranjos'],
  },
};

export const FIRST_NAMES = ['James', 'Maria', 'Robert', 'Linda', 'Michael', 'Sarah', 'David', 'Emma', 'Daniel', 'Olivia',
  'Thomas', 'Sophia', 'Christopher', 'Isabella', 'Matthew', 'Charlotte', 'Anthony', 'Amelia', 'Mark', 'Mia', 'Paul',
  'Grace', 'Steven', 'Chloe', 'Andrew', 'Lucia', 'Kevin', 'Hannah', 'Brian', 'Priya', 'Carlos', 'Yuki', 'Ahmed', 'Elena'];
export const LAST_NAMES = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Martinez',
  'Wilson', 'Anderson', 'Taylor', 'Thomas', 'Moore', 'Martin', 'Lee', 'Thompson', 'White', 'Harris', 'Clark', 'Lewis',
  'Walker', 'Hall', 'Young', 'King', 'Wright', 'Lopez', 'Hill', 'Green', 'Adams', 'Nakamura', 'Patel', 'Rossi', 'Kowalski'];
export const FEATURES = ['pool', 'garage', 'waterfront', 'fireplace', 'view', 'basement', 'cooling'];

// Buyers in one market who are shopping in another (relocation, second homes).
export const CROSS_BORDER = [
  { from: 'london', to: 'costadelsol', count: 4 },
  { from: 'london', to: 'longisland', count: 2 },
  { from: 'toronto', to: 'longisland', count: 3 },
  { from: 'longisland', to: 'costadelsol', count: 2 },
  { from: 'toronto', to: 'costadelsol', count: 2 },
];
