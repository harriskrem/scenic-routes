import { expect, test } from '@playwright/test';

test('detects Amsterdam without setting endpoints and plans walks in each supported city', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude: 4.895, latitude: 52.37 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/');
  await expect(page.locator('#city-select')).toHaveValue('amsterdam');
  await expect(page.locator('.location-status')).toHaveText('Showing Amsterdam.');
  await expect(page.locator('#from-input')).toHaveValue('');
  await expect(page.locator('#to-input')).toHaveValue('');
  await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true');
  await page.screenshot({ path: '/tmp/scenic-routes-amsterdam-desktop.png' });
  for (const city of ['amsterdam', 'luxembourg', 'athens']) {
    await page.locator('.city-picker > summary').click();
    await page.locator('#city-select').selectOption(city);
    await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true');
    await expect(page.locator('#from-input')).toHaveValue('');
    await expect(page.locator('.map-pin')).toHaveCount(0);
    await page.locator('#suggestions > summary').click();
    await page.locator('[data-example="0"]').click();
    const request = page.waitForRequest((request) => request.url().includes('/api/route?'));
    await page.locator('#find-route').click();
    expect(new URL((await request).url()).searchParams.get('city')).toBe(city);
    await expect(page.locator('#route-results')).toBeVisible({ timeout: 60000 });
    await expect(page.locator('#status')).toHaveText(
      'Your walk is ready. Select a route or explore nearby places.',
    );
    await expect(page.locator('.map-pin')).toHaveCount(2);
  }
  expect(errors).toEqual([]);
});

test('phone city selection remembers a manual city and keeps it outside supported coverage', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude: 2.35, latitude: 48.86 });
  await page.addInitScript(() => localStorage.setItem('scenic-city', 'luxembourg'));
  await page.goto('/');
  await expect(page.locator('#city-select')).toHaveValue('luxembourg');
  await expect(page.locator('.location-status')).toHaveText(
    'No supported area nearby. Choose a city.',
  );
  await expect(page.locator('.map-region')).toHaveAttribute(
    'aria-label',
    'Interactive walking map of Luxembourg City',
  );
  await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '/tmp/scenic-routes-luxembourg-phone.png', fullPage: true });
  await page.locator('.city-picker > summary').click();
  await page.locator('#city-select').selectOption('amsterdam');
  await expect(page.locator('#suggestions .suggestion')).toHaveCount(3);
  await expect(page.locator('#find-route')).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('scenic-city'))).toBe('amsterdam');
});

test('switching cities discards a pending street-score layer', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude: 23.73, latitude: 37.975 });
  await page.goto('/');
  await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true');
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/niceness.geojson?city=athens', async (route) => {
    await waiting;
    await route.fulfill({ json: { type: 'FeatureCollection', features: [] } }).catch(() => {});
  });
  const request = page.waitForRequest('**/api/niceness.geojson?city=athens');
  await page.locator('.map-layers > summary').click();
  await page.locator('#heatmap-toggle').click();
  await request;
  await page.locator('.city-picker > summary').click();
  await page.locator('#city-select').selectOption('amsterdam');
  finish();
  await expect(page.locator('.map-region')).toHaveAttribute(
    'aria-label',
    'Interactive walking map of Amsterdam',
  );
  await expect(page.locator('#heatmap-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#heatmap-legend')).toBeHidden();
});

for (const [width, height] of [
  [1440, 900],
  [375, 812],
]) {
  test(`GPS starting point and a manually chosen destination work at ${width}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height });
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ longitude: 23.7206, latitude: 37.9767 });
    const routeRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/route?')) routeRequests.push(request.url());
    });
    await page.route('**/api/search?*', (route) =>
      route.fulfill({
        json: {
          results: [
            {
              name: 'Acropolis Museum',
              label: 'Acropolis Museum, Athens',
              coordinates: [23.7286, 37.9685],
            },
          ],
        },
      }),
    );
    await page.goto('/');
    await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true');
    const chooseDestination = async () => {
      await page.locator('#to-input').fill('Acropolis Museum');
      await page.locator('#to-input').press('Enter');
      await page.locator('#to-results button').click();
    };
    if (width === 1440) await chooseDestination();
    const gpsButton = page.getByRole('button', {
      name: 'Use my current location as starting point',
    });
    await expect(gpsButton).toHaveCount(1);
    if (width === 1440) await gpsButton.press('Enter');
    else await gpsButton.click();
    await expect(page.locator('#from-input')).toHaveValue('Current location');
    await expect(gpsButton).toBeEnabled();
    if (width === 375) {
      await expect(page.locator('#to-input')).toHaveValue('');
      await chooseDestination();
    }
    await expect(page.locator('#to-input')).toHaveValue('Acropolis Museum, Athens');
    expect(routeRequests).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: `/tmp/scenic-gps-start-${width}.png`, fullPage: true });
    if (width === 375)
      await page.locator('.itinerary').screenshot({ path: '/tmp/scenic-gps-start-inputs.png' });
    await page.locator('#find-route').click();
    await expect(page.locator('#route-results')).toBeVisible();
    expect(new URL(routeRequests[0]).searchParams.get('from')).toBe('37.9767,23.7206');
    expect(new URL(routeRequests[0]).searchParams.get('to')).toBe('37.9685,23.7286');
    await expect(page.locator('.walk-summary')).toContainText('Acropolis Museum, Athens');
  });
}
