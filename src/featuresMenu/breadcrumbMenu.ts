import AjaxRedirect from "olive/mvc/ajaxRedirect";
import FeaturesMenu from "./featuresMenu";

export default class BreadcrumbMenu implements IService {

    // The menu node the trail is currently drawn for, and the address it was drawn for.
    // A click draws the trail straight away, then the view change that follows re-draws it
    // from the new address; these let that second pass tell "the click already got this right"
    // apart from "we have landed somewhere the menu says nothing about".
    private renderedNode: Element = null;
    private renderedFor: string = null;

    constructor(private ajaxRedirect: AjaxRedirect) { }

    public enableBreadcrumb() {
        this.refresh();
    }

    public bindItemListClick() {

        //select feature items
        this.bindFeatureMenuItemsClicks($("div.item > a:not([href=''])"));
    }

    bindFeatureMenuItemsClicks(selector: JQuery) {
        // Bound by namespace and unbound first: this runs again on every ajax view change, and
        // anchors that survive a partial update would otherwise collect one handler per update.
        selector.off("click.breadcrumb").on("click.breadcrumb", e => this.onLinkClicked($(e.currentTarget)));
    }

    onLinkClicked(link: JQuery) {
        // A menu item names its own page, so there is no sub page title to add here. The view
        // change that follows re-draws the trail anyway, and by then the page is known.
        this.render(this.findNodeForLink(link), this.normalizePath(link.attr("href")), null);
    }

    // Re-draws the trail for whatever the address bar now holds. Called after every view change,
    // so navigations that no menu click started - the back button, a row opened from a list, an
    // in page link, a page loaded directly by its address - get a trail that matches the screen.
    // A page opened inside the view frame passes its own title, which the hub document does not hold.
    public refresh(pageTitle: string = undefined) {
        // The side menu can be replaced by an ajax update, taking its handlers with it, so the
        // links are bound again here. Handlers are namespaced and replaced, so they never stack.
        this.bindFeatureMenuItemsClicks($(".features-side-menu .feature-menu-item > a:not([href=''])"));

        const address = window.location.pathname + window.location.search;
        const path = this.normalizePath(address);
        const holder = pageTitle === undefined ? this.currentTitleHolder() : $();
        const title = pageTitle === undefined ? this.titleOf(holder) : (pageTitle || "");
        // Only a title the page declared itself can say where its steps lead. One handed in - from
        // the view frame or an error card - is a bare string, so its steps stay plain.
        const stepLinks = this.stepLinksOf(holder);
        const node = this.findNodeForUrl(address);

        if (node) {
            // A page the menu names needs no title of its own; the menu item already is its name.
            // Anything below one - a row opened for viewing or editing - does, so it is added.
            this.render(node, path, this.namesAddress(node, address) ? null : title, stepLinks);
            return;
        }

        // The menu holds nothing for this address. If the click that brought us here drew a
        // trail for this very address, that trail is still the right one.
        if (this.renderedNode && document.body.contains(this.renderedNode)
            && this.renderedFor === path) return;

        // Otherwise name the page on its own rather than leaving the previous page's trail up.
        this.render(null, path, title, stepLinks);
    }

    // The element holding the title of the page now on screen, as the view itself declared it.
    // Titles inside a modal are skipped: a modal leaves the address bar alone, so it is not the page
    // the trail describes. So are titles inside a named main tag, which is a region of the page
    // rather than the page: several such regions can sit on one page, each declaring a title of its
    // own, and document order would otherwise decide which of them named the trail.
    private currentTitleHolder(): JQuery {
        const namesThePage = (i: number, el: Element) =>
            $(el).closest(".modal, .modal-dialog, main[name^='$']").length === 0;

        // The page content declares its own title inside main. Only if nothing there does is the
        // rest of the document consulted, so a module that reloads in place cannot rename the page.
        let holders = $("main [id='page_meta_title']").filter(namesThePage);
        if (!holders.length) holders = $("[id='page_meta_title']").filter(namesThePage);

        return holders.first();
    }

    private titleOf(holder: JQuery): string {
        if (!holder.length) return "";

        const declared = holder.attr("value");

        return ((declared === undefined ? holder.val() : declared) || "").toString().trim();
    }

    // Where the steps of the title lead, when the page says so: a data-links attribute on the title
    // holding a JSON object from a step's name to its address, such as
    // {"ags-hub": "/[devops]/repositories/1f2e...", "Deploys to lsi-hub": "/[devops]/repositories/deploys?cd=9a8b..."}.
    // An id in an address is what a title leaves out, so only the page can supply these. Keyed by
    // lower cased name, as steps are matched to the menu. Anything unreadable is ignored: the trail
    // then reads as it did before, with those steps as plain text.
    private stepLinksOf(holder: JQuery): { [step: string]: string } {
        const links: { [step: string]: string } = {};

        const declared = holder.length ? holder.attr("data-links") : null;
        if (!declared) return links;

        let parsed: any;
        try { parsed = JSON.parse(declared); }
        catch (e) { return links; }

        if (!parsed || typeof parsed !== "object") return links;

        Object.keys(parsed).forEach(step => {
            const address = parsed[step];
            // Only an address within the hub: a site relative path, never a scheme such as "javascript:".
            if (typeof address === "string" && address.startsWith("/") && !address.startsWith("//"))
                links[step.trim().toLowerCase()] = address;
        });

        return links;
    }

    // Whether the menu node is the page at this address, rather than a feature it sits under.
    private namesAddress(node: Element, url: string): boolean {
        if (!node) return false;

        const href = $(node).children("a").first().attr("href");
        return !!href && this.normalizePath(href) === this.normalizePath(url);
    }

    onBreadcrumbLinkClicked(link: JQuery) {
        const menuLink = this.menuLinkOf(link);

        if (menuLink.length == 0) {
            $("[data-module=SideBarTopModule] .logo img").click();
            return false;
        }

        // The flag belongs on the menu item, which is what reads it when deciding whether the
        // click should collapse the branch. Stepping up the trail should leave the menu open.
        menuLink.closest(".feature-menu-item").attr("no-collapse", "no-collapse");
        menuLink.click();

        return false;
    }

    // The side menu anchor a breadcrumb item stands for. Found by the node id stamped on the item,
    // so the click lands on the menu item itself and the menu expands and highlights with it, and
    // by address for menus whose items carry no id.
    private menuLinkOf(breadcrumbLink: JQuery): JQuery {
        const href = breadcrumbLink.attr("href");
        if (!href) return $();

        const itemId = breadcrumbLink.attr("data-itemid");
        if (itemId) {
            // getElementById rather than a "#id" selector: ids come from the server and may hold
            // characters that would otherwise be read as selector syntax.
            const node = document.getElementById(itemId);
            const own = node ? $(node).children("a").filter((i, el) => $(el).attr("href") === href).first() : $();
            if (own.length) return own;
        }

        return this.menuLinks().filter((i, el) => $(el).attr("href") === href).first();
    }

    // ================= Finding the menu node =================

    private menuLinks(): JQuery {
        return $(".features-side-menu .feature-menu-item > a[href]").filter((i, el) => !!$(el).attr("href"));
    }

    // The menu node a clicked link stands for. The link is either a side menu link itself, or a
    // mid page item that carries the id (or data-nodeid) of the side menu node it duplicates.
    private findNodeForLink(link: JQuery): Element {
        if (!link || !link.length) return null;

        const own = link.closest(".features-side-menu li");
        if (own.length) return own[0];

        const referenced = link.attr("id") || link.closest("[data-nodeid]").attr("data-nodeid")
            || link.closest("div.item").attr("id");
        if (referenced) {
            // getElementById rather than a "#id" selector: ids come from the server and may hold
            // characters that would otherwise be read as selector syntax.
            const node = document.getElementById(referenced);
            if (node && $(node).closest(".features-side-menu").length) return node;
        }

        // Nothing links it to a menu node, so fall back to what its address says.
        return this.findNodeForUrl(link.attr("href"));
    }

    // The menu node whose link points at the given address. Tries the whole address first, then
    // the path alone, then the longest menu path the address sits under - so a detail page still
    // shows the trail of the feature it belongs to.
    private findNodeForUrl(url: string): Element {
        const targetFull = this.normalizeUrl(url, true);
        const targetPath = this.normalizePath(url);
        if (!targetPath) return null;

        let exact: Element = null;
        let byPath: Element = null;
        let byPrefix: Element = null;
        let prefixLength = 0;

        this.menuLinks().each((i, el) => {
            const href = $(el).attr("href");
            const full = this.normalizeUrl(href, true);
            const path = this.normalizePath(href);
            if (!path || path === "/") return;

            if (!exact && full === targetFull) exact = el;
            if (!byPath && path === targetPath) byPath = el;

            if (path.length > prefixLength && targetPath.startsWith(path + "/")) {
                byPrefix = el;
                prefixLength = path.length;
            }
        });

        const link = exact || byPath || byPrefix;
        if (!link) return null;

        const node = $(link).closest(".features-side-menu li");
        return node.length ? node[0] : null;
    }

    // Menu links, hub addresses and service addresses spell the same feature differently:
    // "/[CRM]/customers", "/hub/crm/customers" and "https://hub.x.com/crm/customers" are one page.
    // This reduces all of them to "/crm/customers" so they can be compared.
    private normalizeUrl(url: string, keepQuery: boolean): string {
        if (!url) return "";

        let path = url.trim().toLowerCase();
        if (!path || path === "#") return "";

        const scheme = path.indexOf("://");
        if (scheme !== -1) {
            const firstSlash = path.indexOf("/", scheme + 3);
            path = firstSlash === -1 ? "/" : path.substring(firstSlash);
        }

        if (!keepQuery) {
            const query = path.search(/[?#]/);
            if (query !== -1) path = path.substring(0, query);
        }

        path = path.replace("[", "").replace("]", "");

        if (!path.startsWith("/")) path = "/" + path;
        if (path.startsWith("/hub/")) path = path.substring("/hub".length);
        else if (path === "/hub") path = "/";

        if (path.length > 1) path = path.replace(/\/+$/, "");

        return path;
    }

    private normalizePath(url: string): string {
        return this.normalizeUrl(url, false);
    }

    // ================= Drawing the trail =================

    // The node and every menu level above it, root first. Only levels inside the side menu count,
    // so nothing from the surrounding page layout can find its way into the trail.
    private trailOf(node: Element): Element[] {
        if (!node) return [];

        const menu = $(node).closest(".features-side-menu");
        if (!menu.length) return [node];

        const levels = ($(node).parents("li").filter((i, el) => $.contains(menu[0], el)).get() as Element[]).reverse();
        levels.push(node);

        return levels.filter((el, i) => levels.indexOf(el) === i);
    }

    render(node: Element, address: string, pageTitle: string, stepLinks: { [step: string]: string } = {}) {
        const bar = $(".breadcrumb");
        if (!bar.length) return;

        bar.show().empty();
        bar.append(`<li class="breadcrumb-item"><a href="${window.location.origin}/under/" data-redirect="ajax">Home</a></li>`);

        const trail = this.trailOf(node);
        trail.forEach(el => this.appendMenuCrumb(bar, el));

        this.appendPageTrail(bar, pageTitle, trail.length > 0, stepLinks);

        this.renderedNode = node;
        this.renderedFor = address;

        // A side menu click selects its item itself, but a navigation started anywhere else - an
        // in page link, the back button, a redirect - would otherwise leave the previous page
        // selected until the next full page load.
        FeaturesMenu.select(node);

        this.ajaxRedirect.enableRedirect(bar.find("a[data-redirect=ajax]"));

        // The Home item is left to its ajax redirect; the rest are handed to the menu.
        bar.find(".breadcrumb-item > a[data-itemid]").off("click.breadcrumb").on("click.breadcrumb", e => {
            e.preventDefault();
            this.onBreadcrumbLinkClicked($(e.currentTarget));
        });
    }

    // One step of the trail, taken from a menu item.
    private appendMenuCrumb(bar: JQuery, level: Element) {
        const anchor = $(level).children("a").first();
        const text = anchor.text().trim();
        if (!text) return;

        const path = anchor.attr("href");

        if (!path) {
            // A grouping level with nothing to navigate to. It still names a step of the trail.
            this.appendStep(bar, text);
            return;
        }

        const nodeId = $(level).attr("id") || "";
        const item = $(`<li class="breadcrumb-item"><a href="${this.escape(path)}" data-redirect="ajax" data-itemid="${this.escape(nodeId)}">${this.escape(text)}</a></li>`)
            .appendTo(bar);

        // Only hub pages are fetched by ajax. Anything else is a service page, which the menu
        // item itself knows how to open, so the click is handed to the menu instead.
        if (!path.startsWith("/under/")) item.find("a").removeAttr("data-redirect");
    }

    // The steps the menu could not supply, read from the page's own title. An auto generated one
    // names the service and every level above the page: "CRM > Customers > Edit customer". Below a
    // menu trail only what comes after it is added, and a page the menu does not list at all -
    // reached by a direct address, or from another service - gets its whole trail from here.
    private appendPageTrail(bar: JQuery, pageTitle: string, underMenuTrail: boolean, stepLinks: { [step: string]: string }) {
        const parts = this.titleParts(pageTitle);
        if (!parts.length) return;

        const steps = underMenuTrail ? this.partsBelowTrail(bar, parts) : parts;

        steps.forEach((step, i) => {
            // A page can share its parent's name. Keep the parent link and mark the page separately.
            if (i === steps.length - 1) {
                bar.append(`<li class="breadcrumb-item active" aria-current="page">${this.escape(step)}</li>`);
                return;
            }

            // Only skip repeated intermediate levels.
            if (step.toLowerCase() === bar.children().last().text().trim().toLowerCase()) return;

            // A level the page itself gave an address for links there. A record's own page - a
            // repository, a customer - is one the menu cannot name, since its address holds an id.
            const declared = stepLinks[step.toLowerCase()];
            if (declared) {
                bar.append(`<li class="breadcrumb-item"><a href="${this.escape(declared)}" data-redirect="ajax">${this.escape(step)}</a></li>`);
                return;
            }

            // Otherwise a level above it is only worth a link when the menu holds one item by that
            // name. Anything less certain would send the user somewhere the title never promised.
            const named = this.menuNodeNamed(step);
            if (named) this.appendMenuCrumb(bar, named);
            else this.appendStep(bar, step);
        });
    }

    // The parts of the title that sit below the trail the menu already drew. They are lined up by
    // the deepest menu item's name; a title that does not mention it contributes the page alone.
    private partsBelowTrail(bar: JQuery, parts: string[]): string[] {
        const deepest = bar.children().last().text().trim().toLowerCase();
        // Only ancestors can overlap the menu. The last part belongs to the current page.
        const at = parts.slice(0, -1).map(p => p.toLowerCase()).lastIndexOf(deepest);

        if (at === -1) return parts.slice(parts.length - 1);

        return parts.slice(at + 1);
    }

    private titleParts(pageTitle: string): string[] {
        return (pageTitle || "").split(" > ").map(p => p.trim()).filter(p => p.length > 0);
    }

    // The menu item of that name, when exactly one carries it.
    private menuNodeNamed(name: string): Element {
        const wanted = name.trim().toLowerCase();
        if (!wanted) return null;

        const matches = this.menuLinks().filter((i, el) => $(el).text().trim().toLowerCase() === wanted);
        if (matches.length !== 1) return null;

        const level = matches.closest(".features-side-menu li");
        return level.length ? level[0] : null;
    }

    private appendStep(bar: JQuery, text: string) {
        bar.append(`<li class="breadcrumb-item">${this.escape(text)}</li>`);
    }

    private escape(value: string): string {
        return $("<div/>").text(value == null ? "" : value).html().replace(/"/g, "&quot;");
    }
}
