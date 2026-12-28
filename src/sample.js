import { createRandom } from './random.js';

// The history of an invented lunch-delivery app, so there is a sky to look at
// before a real repository is opened. None of these people exist.
const PEOPLE = [
  { author: 'Meera', email: 'meera@example.com', share: 6, hours: [9, 19] },
  { author: 'Farhan', email: 'farhan@example.com', share: 4, hours: [20, 27] },
  { author: 'Tuli', email: 'tuli@example.com', share: 2, hours: [11, 17] },
];

// Files on one row tend to change together. The number is how often the row is picked.
const FEATURES = [
  [9, 'server/orders/order.js', 'server/orders/routes.js', 'server/orders/pricing.js', 'web/checkout/Summary.jsx', 'tests/orders.test.js'],
  [6, 'server/orders/pricing.js', 'web/checkout/Coupons.jsx', 'server/orders/coupons.js'],
  [6, 'web/menu/MenuPage.jsx', 'web/menu/DishCard.jsx', 'web/menu/menu.css', 'web/menu/filters.js'],
  [5, 'server/menu/dish.js', 'server/menu/routes.js', 'web/menu/DishCard.jsx', 'tests/menu.test.js'],
  [4, 'server/riders/rider.js', 'server/riders/dispatch.js', 'server/riders/routes.js', 'tests/dispatch.test.js'],
  [4, 'server/riders/dispatch.js', 'mobile/screens/Map.js', 'mobile/lib/location.js'],
  [3, 'mobile/screens/Home.js', 'mobile/screens/Pickup.js', 'mobile/components/Button.js', 'mobile/theme.js'],
  [3, 'mobile/screens/Earnings.js', 'mobile/lib/money.js', 'server/riders/payouts.js'],
  [3, 'web/checkout/Payment.jsx', 'server/payments/gateway.js', 'server/payments/refunds.js', 'tests/payments.test.js'],
  [3, 'web/account/Profile.jsx', 'web/account/Addresses.jsx', 'server/users/user.js', 'server/users/routes.js'],
  [2, 'server/users/session.js', 'web/account/SignIn.jsx', 'mobile/screens/SignIn.js'],
  [2, 'web/shared/Header.jsx', 'web/shared/Footer.jsx', 'web/shared/base.css', 'web/shared/Modal.jsx'],
  [2, 'server/db/schema.sql', 'server/db/migrate.js', 'server/orders/order.js', 'server/menu/dish.js'],
  [2, 'server/notify/sms.js', 'server/notify/email.js', 'server/notify/templates.js'],
  [2, 'infra/deploy.yml', 'infra/Dockerfile', 'infra/nginx.conf'],
  [1, 'README.md', 'docs/setup.md', 'docs/api.md', 'docs/oncall.md'],
  [1, 'package.json', 'web/vite.config.js', 'server/index.js', 'server/config.js'],
  [1, 'web/shared/dates.js', 'web/shared/currency.js', 'web/shared/icons.jsx'],
  [1, 'server/reports/daily.js', 'server/reports/export.js', 'web/admin/Reports.jsx', 'web/admin/Chart.jsx'],
];
const ABANDONED = ['server/legacy/import.js', 'server/legacy/csv.js', 'web/legacy/Banner.jsx', 'mobile/screens/Wallet.js'];
const COMMITS = 460;
const HOUR = 3600;

export function createSample() {
  const random = createRandom(27);
  const known = new Set();
  const commits = [];
  let day = Math.floor(Date.UTC(2026, 0, 12) / 1000);

  function add(paths, kind) {
    const person = random.weighted(PEOPLE, (p) => p.share);
    const hour = Math.floor(random.between(...person.hours));
    const id = String(commits.length);
    commits.push({
      id, author: person.author, email: person.email, subject: '', time: day + hour * HOUR, hour: hour % 24,
      changes: paths.map((path) => ({
        path, id: `${path}@${id}`, kind: kind ?? (known.has(path) ? 'modified' : 'added'),
      })),
    });
    for (const path of paths) known.add(path);
  }

  while (commits.length < COMMITS) {
    const progress = commits.length / COMMITS;
    // Later rows appear only as the project grows into them.
    const open = FEATURES.slice(0, Math.ceil(3 + progress * 1.6 * FEATURES.length));
    const [, ...files] = random.weighted(open, ([weight]) => weight);
    const touched = files.filter(() => random.chance(0.6));
    if (touched.length) add(touched);
    if (commits.length === 30) add(ABANDONED);
    if (commits.length === 300) add(ABANDONED, 'deleted');
    if (random.chance(0.45)) day += 24 * HOUR * (random.chance(0.06) ? 9 : 1);
  }
  return commits;
}
