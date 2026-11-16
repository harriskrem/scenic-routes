import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page) {
  await page.route('**/api/reverse?*', (route) =>
    route.fulfill({
      json: {
        result: {
          name: 'Map point',
          label: 'Selected street, Athens',
          coordinates: [23.73, 37.975],
        },
      },
    }),
  );
  await page.goto('/');
  await expect(page.locator('.map-region')).toHaveAttribute('data-map-ready', 'true', {
    timeout: 60_000,
  });
  await expect(page.locator('#map canvas')).toHaveCount(1);
}
async function example(page: Page, index = 0) {
  if (await page.locator('#suggestions').count())
    await page.locator('#suggestions > summary').click();
  if (index === 2 || index === 4) await page.locator('.extra-walks summary').click();
  if (await page.locator('#suggestions').count())
    await page.locator(`[data-example="${index}"]`).click();
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toHaveText(
    'Your walk is ready. Select a route or explore nearby places.',
    { timeout: 30_000 },
  );
  await expect(page.locator('#route-results')).toBeVisible();
}

test('built HTML contains useful content with JavaScript disabled and unknown URLs return 404', async ({
  browser,
  request,
}) => {
  const response = await request.get('/');
  const html = await response.text();
  expect(response.status()).toBe(200);
  expect(html).toContain('Scenic Walking Routes in Athens');
  expect(html).toContain('Plan a walk');
  expect(html).toContain('Thiseio → Acropolis Museum');
  expect(html).toContain('Scenic scores combine pedestrian streets');
  expect(html).not.toContain('<!--app-html-->');
  expect(html).not.toContain('unpkg.com');
  expect((await request.get('/missing-page')).status()).toBe(404);
  expect((await request.get('/api/health')).status()).toBe(200);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(new URL('/', response.url()).href);
  await expect(page.getByRole('heading', { name: 'Plan a walk' })).toBeVisible();
  await expect(page.locator('noscript .map-failure')).toBeVisible();
  await page.locator('.panel-footer summary').click();
  await expect(
    page.getByText('Scenic scores combine pedestrian streets', { exact: false }),
  ).toBeVisible();
  await context.close();
});

test('hydrates cleanly and runs all five Athens walks, swaps, slider, places, heatmap and reset', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  await openApp(page);
  await page.screenshot({ path: '/tmp/scenic-routes-desktop-initial.png' });
  for (const index of [0, 1, 2, 3, 4]) {
    await example(page, index);
    await expect(page.locator('.map-pin')).toHaveCount(2);
    await expect(page.locator('#fast-time')).toContainText('min');
    await expect(page.locator('#scenic-distance')).toContainText(/km| m/);
    if (index === 0) {
      await expect(page.locator('.comparison')).toBeInViewport();
      await page.screenshot({ path: '/tmp/scenic-routes-desktop-route.png' });
      await page.locator('#walk-warnings summary').click();
      await expect(page.locator('#warning-list li').first()).toBeVisible();
      if (await page.locator('#show-more').isVisible()) {
        const before = await page.locator('#places-list li').count();
        await page.locator('#show-more').click();
        expect(await page.locator('#places-list li').count()).toBeGreaterThan(before);
      }
      await page.locator('#places-list button').first().click();
      await expect(page.locator('.maplibregl-popup')).toBeVisible();
    }
    await page.locator('#clear-route').click();
    await expect(page.locator('.map-pin')).toHaveCount(0);
    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);
  }
  await example(page);
  await page.locator('#change-route').click();
  const previous = await page.locator('#from-input').inputValue();
  await page.locator('#swap').click();
  await expect(page.locator('#to-input')).toHaveValue(previous);
  await expect(page.locator('#route-results')).toHaveCount(0);
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toContainText('Your walk is ready.');
  await page.locator('#change-route').click();
  await page.locator('.distance-settings summary').click();
  const slider = page.locator('#detour');
  await slider.focus();
  await slider.press('ArrowRight');
  await expect(slider).toBeFocused();
  await expect(page.locator('#route-results')).toHaveCount(0);
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toContainText('Your walk is ready.');
  await page.locator('#change-route').click();
  await page.locator('.distance-settings summary').click();
  await slider.fill('1');
  await expect(page.locator('#detour-value')).toHaveText('No extra distance');
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toContainText('Your walk is ready.');
  await expect(page.locator('#route-benefit')).toContainText('The direct way');
  await page.locator('.map-layers > summary').click();
  await page.locator('#heatmap-toggle').click();
  await expect(page.locator('#heatmap-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#heatmap-legend')).toBeVisible();
  await page.locator('#heatmap-toggle').click();
  await expect(page.locator('#heatmap-legend')).toBeHidden();
  await page.locator('#fit-map').click();
  await expect(page.locator('#map canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('phone layout supports map selection, pin dragging and keyboard search without autocomplete', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.screenshot({ path: '/tmp/scenic-routes-mobile-initial.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const canvas = page.locator('#map canvas');
  await canvas.click({ position: { x: 140, y: 180 } });
  await expect(page.locator('#from-input')).toHaveValue('Selected street, Athens');
  await canvas.click({ position: { x: 220, y: 220 } });
  await expect(page.locator('#route-results')).toHaveCount(0);
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toContainText('Your walk is ready.');
  await page.locator('#change-route').click();
  const pin = await page.locator('.map-pin.start').boundingBox();
  expect(pin).toBeTruthy();
  if (!pin) throw new Error('Starting pin has no bounding box');
  await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
  await page.mouse.down();
  await page.mouse.move(pin.x + pin.width / 2 + 20, pin.y + pin.height / 2 + 10, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#route-results')).toHaveCount(0);
  await expect(page.locator('.place-pin')).toHaveCount(0);
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toContainText('Your walk is ready.');
  await page.locator('#clear-route').click();
  let requests = 0;
  // Deterministic search fixture: do not repeatedly hit the rate-limited public provider.
  await page.route('**/api/search?*', (route) => {
    requests++;
    return route.fulfill({
      json: {
        results: [
          {
            name: 'Acropolis Museum',
            label: 'Acropolis Museum, Athens',
            coordinates: [23.7286, 37.9685],
          },
        ],
      },
    });
  });
  await page.locator('#from-input').fill('Museum');
  expect(requests).toBe(0);
  await page.locator('#from-input').press('Enter');
  await expect(page.locator('#from-results')).toBeVisible();
  expect(requests).toBe(1);
  await page.locator('#from-input').press('Escape');
  await expect(page.locator('#from-results')).toBeHidden();
  await expect(page.locator('#from-input')).toHaveValue('Museum');
  await page.locator('#from-input').press('Enter');
  await page.locator('#from-input').press('ArrowDown');
  await expect(page.locator('#from-input')).toHaveAttribute(
    'aria-activedescendant',
    'from-option-0',
  );
  await page.locator('#from-input').press('Enter');
  await expect(page.locator('#from-input')).toHaveValue('Acropolis Museum, Athens');
  await expect(page.locator('.map-pin')).toHaveCount(1);
  await page.locator('#from-input').fill('Changed');
  await expect(page.locator('.map-pin')).toHaveCount(0);
  expect(requests).toBe(2);
});

test('search empty/error and route error states recover without breaking the planner', async ({
  page,
}) => {
  await openApp(page);
  await page.route('**/api/search?*', (route) => route.fulfill({ json: { results: [] } }));
  await page.locator('#from-input').fill('Unknown place');
  await page.locator('#from-input').press('Enter');
  await expect(page.locator('#from-feedback')).toContainText('No places found');
  await page.unroute('**/api/search?*');
  await page.route('**/api/search?*', (route) =>
    route.fulfill({ status: 502, json: { detail: 'Place search is unavailable.' } }),
  );
  await page.locator('#from-input').press('Enter');
  await expect(page.locator('#status')).toHaveText('Place search is unavailable.');
  await expect(page.getByRole('button', { name: 'Search starting place' })).toBeEnabled();
  await page.route('**/api/route?*', (route) =>
    route.fulfill({
      status: 422,
      json: { detail: 'Choose points closer to the walking network.' },
    }),
  );
  await page.locator('#suggestions > summary').click();
  await page.locator('[data-example="0"]').click();
  await page.locator('#find-route').click();
  await expect(page.locator('#status')).toHaveText('Choose points closer to the walking network.');
  await expect(page.locator('#find-route')).toBeEnabled();
  await page.unroute('**/api/route?*');
  await example(page);
});

test('phone calculation is explicit and place markers follow the selected route', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/route?')) requests++;
  });
  await expect(page.locator('#find-route')).toBeDisabled();
  await page.locator('#suggestions > summary').click();
  await page.locator('[data-example="0"]').click();
  await expect(page.locator('#find-route')).toBeEnabled();
  expect(requests).toBe(0);
  await page.locator('.walk-settings > summary').click();
  await page.getByRole('radio', { name: 'Shortest', exact: true }).check();
  await expect(page.locator('.distance-settings')).toBeHidden();
  await page.getByRole('radio', { name: 'Scenic', exact: true }).check();
  await page.locator('.distance-settings summary').click();
  await page.locator('#detour').fill('1.5');
  expect(requests).toBe(0);
  await page.locator('.distance-settings summary').click();
  const resultPromise = page.waitForResponse((response) => response.url().includes('/api/route?'));
  await page.locator('#find-route').click();
  const result = await (await resultPromise).json();
  await expect(page.locator('#route-results')).toBeVisible();
  await expect(page.locator('.place-pin')).toHaveCount(result.scenic.pois.length);
  await page.screenshot({ path: '/tmp/scenic-routes-mobile-route.png', fullPage: true });
  const endpoints = await page.locator('.walk-summary > div').allTextContents();
  await page.locator('#places-list button').first().click();
  await expect(page.locator('.maplibregl-popup')).toBeInViewport();
  await expect(page.locator('.place-pin.selected')).toHaveText('1');
  await expect(page.locator('#places-list button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.maplibregl-popup-close-button').click();
  await page.locator('.place-pin').first().focus();
  await page.locator('.place-pin').first().press('Enter');
  await expect(page.locator('.maplibregl-popup')).toBeVisible();
  expect(await page.locator('.walk-summary > div').allTextContents()).toEqual(endpoints);
  expect(requests).toBe(1);
  await page.locator('.route-option').nth(1).click();
  await expect(page.locator('.place-pin')).toHaveCount(result.fastest.pois.length);
  await expect(page.locator('#places-count')).toHaveText(`${result.fastest.pois.length} nearby`);
  await expect(page.locator('.maplibregl-popup')).toHaveCount(0);
  expect(requests).toBe(1);
  const mapTop = await page
    .locator('.map-region')
    .evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const controlsBottom = await page
    .locator('.walk-summary')
    .evaluate((el) => el.getBoundingClientRect().bottom + scrollY);
  expect(controlsBottom).toBeLessThanOrEqual(mapTop + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#clear-route').click();
  await expect(page.locator('.place-pin')).toHaveCount(0);
});

test('calculated routes survive map taps until Edit walk is pressed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await example(page);
  const summary = (await page.locator('.walk-summary').textContent()) ?? '';
  const places = await page.locator('.place-pin').count();
  await page.locator('#map canvas').click({ position: { x: 150, y: 60 } });
  await expect(page.locator('#route-results')).toBeVisible();
  await expect(page.locator('.walk-summary')).toHaveText(summary);
  await expect(page.locator('.place-pin')).toHaveCount(places);
  await expect(page.locator('.map-pin.locked')).toHaveCount(2);
  await page.locator('#change-route').click();
  await expect(page.locator('#route-results')).toHaveCount(0);
  await expect(page.locator('#from-input')).toHaveValue('Thiseio');
  await expect(page.locator('#to-input')).toHaveValue('Acropolis Museum');
  await expect(page.locator('.map-pin.locked')).toHaveCount(0);
  await page.locator('#map canvas').click({ position: { x: 150, y: 60 } });
  await expect(page.locator('#from-input')).toHaveValue('Selected street, Athens');
  await page.locator('#find-route').click();
  await expect(page.locator('#route-results')).toBeVisible();
  await expect(page.locator('.map-pin.locked')).toHaveCount(2);
});
