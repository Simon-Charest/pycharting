"use strict";

// The Logs page: administrators see every attempt to sign in, sorted and filtered by any of its columns
const TEXT = {
    fr: {
        "pageTitle": "PyCharting – Journaux",
        "heading": "PyCharting",
        "language": "Langue",
        "nav.home": "Accueil",
        "nav.systems": "Systèmes",
        "nav.users": "Utilisateurs",
        "nav.logs": "Journaux",
        "action.logout": "Se déconnecter",
        "account": "{username} · {role}",
        "role.administrator": "Administrateur",
        "role.collaborator": "Collaborateur",
        "column.attempted": "Date/heure",
        "column.ip": "IP",
        "column.username": "Nom d'utilisateur",
        "column.status": "Statut",
        "status.success": "Succès",
        "status.failure": "Échec",
        "filter.all": "Tous",
        "filter.search": "Rechercher",
        "filter.attempted": "aaaa-mm-jj",
        "count.one": "{visible} tentative",
        "count.other": "{visible} tentatives",
        "count.filtered.one": "{visible} sur {total} tentative",
        "count.filtered.other": "{visible} sur {total} tentatives",
        "error.read_only": "Seuls les administrateurs peuvent consulter les journaux.",
        "error.server": "Le serveur ne répond pas.",
        "error.status": "Erreur du serveur ({status}).",
        "footer.poweredBy": "Propulsé par Ubuntu, Python, NGINX, Let's Encrypt et Namecheap.",
        "footer.privacy": "Ce site conserve uniquement des journaux de connexion à des fins de sécurité. Aucune transmission à des tiers.",
        "footer.copyright": "© SLCTI. Tous droits réservés."
    },
    en: {
        "pageTitle": "PyCharting – Logs",
        "heading": "PyCharting",
        "language": "Language",
        "nav.home": "Home",
        "nav.systems": "Systems",
        "nav.users": "Users",
        "nav.logs": "Logs",
        "action.logout": "Sign out",
        "account": "{username} · {role}",
        "role.administrator": "Administrator",
        "role.collaborator": "Collaborator",
        "column.attempted": "Date/time",
        "column.ip": "IP",
        "column.username": "Username",
        "column.status": "Status",
        "status.success": "Success",
        "status.failure": "Failure",
        "filter.all": "All",
        "filter.search": "Search",
        "filter.attempted": "yyyy-mm-dd",
        "count.one": "{visible} attempt",
        "count.other": "{visible} attempts",
        "count.filtered.one": "{visible} of {total} attempt",
        "count.filtered.other": "{visible} of {total} attempts",
        "error.read_only": "Only administrators can see the logs.",
        "error.server": "The server is not responding.",
        "error.status": "Server error ({status}).",
        "footer.poweredBy": "Powered by Ubuntu, Python, NGINX, Let's Encrypt and Namecheap.",
        "footer.privacy": "This site only keeps sign-in logs, for security. Nothing is shared with third parties.",
        "footer.copyright": "© SLCTI. All rights reserved."
    }
};
const LANGUAGE_STORAGE_KEY = "pycharting.language";  // Shared with the other pages
const COLUMNS = ["attempted", "ip", "username", "status"];
const ICONS = {
    home: ["M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M9 22V12h6v10"],
    systems: ["M3 4h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z", "M12 16v4", "M8 20h8"],
    users: ["M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2", "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"],
    // A page of lines: the record of what happened
    logs: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8", "M10 9H8"],
    logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5", "M21 12H9"]
};

const element = id => document.getElementById(id);

let language = "fr";
let account = null;  // The signed-in administrator
let attempts = [];  // As the server gives them, each with its local time added
let sort = { key: "attempted", direction: -1 };  // The most recent first

function t(key, parameters = {}) {
    return TEXT[language][key].replace(/\{(\w+)\}/g, (_, name) => parameters[name]);
}

function initialLanguage() {
    try {
        const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);

        if (stored in TEXT) {
            return stored;
        }
    }
    catch {
        // Storage can be unavailable; fall back to the browser's language
    }

    return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

function setLanguage(value, remember = false) {
    language = value;
    document.documentElement.lang = language;
    document.title = t("pageTitle");
    document.querySelectorAll("[data-language]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.language === language)));
    document.querySelectorAll("[data-i18n]").forEach(node => node.textContent = t(node.dataset.i18n));
    document.querySelectorAll("[data-i18n-placeholder]").forEach(node => node.placeholder = t(node.dataset.i18nPlaceholder));
    document.querySelectorAll("[data-i18n-label]").forEach(node => node.setAttribute("aria-label", t(node.dataset.i18nLabel)));
    document.querySelectorAll("[data-i18n-title]").forEach(node => {
        node.title = t(node.dataset.i18nTitle);
        node.setAttribute("aria-label", node.title);
    });

    if (remember) {
        try {
            localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
        }
        catch {
            // The choice then only lasts until the page is reloaded
        }
    }

    renderAccount();
    render();
}

function icon(paths) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");

    for (const data of paths) {
        const path = document.createElementNS(namespace, "path");
        path.setAttribute("d", data);
        svg.append(path);
    }

    return svg;
}

function showMessage(text) {
    element("message").textContent = text;
    element("message").hidden = !text;
}

async function request(url) {
    let response;

    try {
        response = await fetch(url);
    }
    catch {
        throw new Error(t("error.server"));
    }

    if (response.status === 401) {
        location.replace("/login");

        throw new Error(t("error.server"));
    }

    if (!response.ok) {
        throw new Error(response.status === 403 ? t("error.read_only") : t("error.status", { status: response.status }));
    }

    return response.json();
}

function renderAccount() {
    const name = account ? [account.first_name, account.last_name].filter(Boolean).join(" ") || account.username : "";
    element("account-name").textContent = account ? t("account", { username: name, role: t(`role.${account.role}`) }) : "";
}

// The server keeps UTC; the page shows the browser's own time, as yyyy-mm-dd hh:mm:ss
function localTime(utc) {
    const moment = new Date(utc.replace(" ", "T") + "Z");

    if (Number.isNaN(moment.getTime())) {
        return utc;
    }

    const two = number => String(number).padStart(2, "0");

    return `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())} ${two(moment.getHours())}:${two(moment.getMinutes())}:${two(moment.getSeconds())}`;
}

const normalize = text => (text ?? "").toLocaleLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function statusOf(attempt) {
    return attempt.success ? "success" : "failure";
}

// What a column shows for an attempt, which is also what it is sorted and filtered by
function valueOf(attempt, key) {
    return key === "status" ? t(`status.${statusOf(attempt)}`) : attempt[key] ?? "";
}

function visibleAttempts() {
    const searches = ["attempted", "ip", "username"].map(key => [key, normalize(element(`filter-${key}`).value.trim())]).filter(([, wanted]) => wanted);
    const status = element("filter-status").value;
    const collator = new Intl.Collator(language, { numeric: true, sensitivity: "base" });

    return attempts
        .filter(attempt => searches.every(([key, wanted]) => normalize(attempt[key]).includes(wanted)))
        .filter(attempt => !status || statusOf(attempt) === status)
        // Equal values keep the most recent first
        .sort((left, right) => sort.direction * collator.compare(valueOf(left, sort.key), valueOf(right, sort.key)) || right.id - left.id);
}

function renderHeaders() {
    const headers = element("headers");
    headers.replaceChildren();

    for (const key of COLUMNS) {
        const header = document.createElement("th");
        const active = sort.key === key;
        const button = document.createElement("button");
        header.scope = "col";
        button.type = "button";
        button.textContent = t(`column.${key}`) + (active ? (sort.direction === 1 ? " ▲" : " ▼") : "");
        button.addEventListener("click", () => {
            // A first click on the date shows the most recent first; on the others, A to Z
            sort = { key, direction: active ? -sort.direction : (key === "attempted" ? -1 : 1) };
            render();
        });
        header.setAttribute("aria-sort", active ? (sort.direction === 1 ? "ascending" : "descending") : "none");
        header.append(button);
        headers.append(header);
    }
}

function cell(text, className = "") {
    const td = document.createElement("td");
    td.textContent = text;
    td.className = className;

    return td;
}

function render() {
    renderHeaders();
    const visible = visibleAttempts();
    const body = element("logs");
    body.replaceChildren();

    for (const attempt of visible) {
        const row = document.createElement("tr");
        row.append(
            cell(attempt.attempted, "date"),
            cell(attempt.ip ?? ""),
            cell(attempt.username),
            cell(t(`status.${statusOf(attempt)}`), statusOf(attempt))
        );
        body.append(row);
    }

    // Out of how many, once a filter hides some
    const filtered = visible.length !== attempts.length;
    const plural = new Intl.PluralRules(language).select(filtered ? attempts.length : visible.length) === "one" ? "one" : "other";
    element("count").textContent = t(filtered ? `count.filtered.${plural}` : `count.${plural}`, { visible: visible.length, total: attempts.length });
}

async function signOut() {
    try {
        await fetch("/auth/logout", { method: "POST" });
    }
    finally {
        location.replace("/login");
    }
}

document.querySelectorAll("[data-language]").forEach(button => button.addEventListener("click", () => setLanguage(button.dataset.language, true)));
document.querySelectorAll(".filters input, .filters select").forEach(filter => filter.addEventListener("input", render));
element("nav-home").append(icon(ICONS.home));
element("nav-systems").append(icon(ICONS.systems));
element("nav-users").append(icon(ICONS.users));
element("nav-logs").append(icon(ICONS.logs));
element("logout").append(icon(ICONS.logout));
element("logout").addEventListener("click", signOut);
setLanguage(initialLanguage());

(async () => {
    try {
        account = await request("/auth/me");
        renderAccount();
        attempts = (await request("/accounts/logins")).map(attempt => ({ ...attempt, attempted: localTime(attempt.attempted) }));
        render();
    }
    catch (error) {
        showMessage(error.message);
    }
})();
