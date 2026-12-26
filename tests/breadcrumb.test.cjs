// Run with node --test tests/breadcrumb.test.cjs (requires Playwright and Firefox).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const browserType = require("playwright")[process.env.BROWSER || "firefox"];

// Exercise the published AMD module with the jQuery version shipped by the Hub.
const readBundle = file => fs.readFileSync(path.join(__dirname, "../dist", file), "utf8");
const bundle = readBundle("bundle-built.js");
function section(start, end) {
    const from = bundle.indexOf(start);
    const to = bundle.indexOf(end, from);
    assert.ok(from >= 0 && to > from, "Expected module in the Hub bundle");
    return bundle.slice(from, to);
}
const jquery = section("( function( global, factory )", "( function( factory )");
const minified = readBundle("bundle-built.min.js");
const start = minified.indexOf('define("app/featuresMenu/breadcrumbMenu"');
const end = minified.indexOf('define("app/model/currentUser"', start);
assert.ok(start >= 0 && end > start);
const builds = {
    development: section("define('app/featuresMenu/breadcrumbMenu'", "//# sourceMappingURL=breadcrumbMenu"),
    minified: minified.slice(start, end).replace(/,\s*$/, ";")
};

for (const [build, breadcrumb] of Object.entries(builds)) test("BreadcrumbMenu.refresh: " + build, async t => {
    const browser = await browserType.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("https://hub.test/**", route => route.fulfill({
        contentType: "text/html",
        body: '<ol class="breadcrumb"></ol><main><input id="page_meta_title"></main>'
    }));
    await page.goto("https://hub.test/repos/1/details");
    await page.addScriptTag({ content: jquery });
    await page.evaluate(() => {
        window.define = (_, deps, factory) => {
            const exports = {};
            factory(null, exports, { default: { select() {} } });
            window.menu = new exports.default({ enableRedirect() {} });
        };
    });
    await page.addScriptTag({ content: breadcrumb });

    for (const [title, side, expected, linked] of [
        ["Repositories > Alpha > Details", "", "Home/Repositories/Alpha/Details", true],
        ["Repositories > Alpha > Alpha", "", "Home/Repositories/Alpha/Alpha", true],
        ["Repositories > Alpha > ALPHA", "", "Home/Repositories/Alpha/ALPHA", true],
        ["Repositories > Alpha > Settings > Alpha", "", "Home/Repositories/Alpha/Settings/Alpha", true],
        ["Repositories > Alpha > Alpha", "Repositories", "Home/Repositories/Alpha/Alpha", true],
        ["Repositories > Alpha > Alpha", "Alpha", "Home/Alpha/Alpha", false],
        ["Repositories > Alpha > Details", "Alpha", "Home/Alpha/Details", false],
        ["Home > Details", "", "Home/Details", false]
    ]) {
        await t.test(title + " (menu: " + (side || "none") + ")", async () => {
            const result = await page.evaluate(({ title, side }) => {
                $(".features-side-menu").remove();
                if (side) $('<ul class="features-side-menu"><li class="feature-menu-item"><a href="/repos"></a></li></ul>')
                    .appendTo("body").find("a").text(side);
                $("#page_meta_title").attr("value", title).attr("data-links", JSON.stringify({ Alpha: "/repos/1" }));
                window.menu.refresh();
                const items = $(".breadcrumb li");
                return {
                    trail: items.get().map(el => el.textContent).join("/"),
                    count: items.filter('[aria-current="page"]').length,
                    current: items.last().is(".active[aria-current=page]") && !items.last().find("a").length,
                    linked: items.find('a[href="/repos/1"]').length === 1
                };
            }, { title, side });
            assert.deepEqual(result, { trail: expected, count: 1, current: true, linked });
        });
    }
});
