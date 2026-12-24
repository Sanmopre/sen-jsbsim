// What people do on the page, for the tests that drive it in a browser.

const row = (page, name) => page.locator('#list button, #others button').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) });
export const pick = (page, name, options) => row(page, name).click(options);
export const openMenu = (page, name) => row(page, name).click({ button: 'right' });

// Opens the menu for those who are chosen, unless it is open, and takes an order in one of its combo boxes.
export async function choose(page, box, order) {
    if (!await page.locator('#menu').isVisible()) await page.locator('#menu_open').click();
    await page.locator('#choices').getByLabel(box, { exact: true }).selectOption({ label: order });
}

// Presses one of the buttons under "More".
export async function more(page, name) {
    await page.locator('#more_open').click();
    await page.locator('#more').getByRole('button', { name, exact: true }).click();
}
