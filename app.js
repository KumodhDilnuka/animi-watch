/* Waifu.pics Grid Viewer - JS */

(function () {
    const API_BASE = 'https://api.waifu.pics';

    const CATEGORIES = [
        'waifu','neko','shinobu','megumin','bully','cuddle','cry','hug','awoo','kiss','lick','pat','smug','bonk','yeet','blush','smile','wave','highfive','handhold','nom','bite','glomp','slap','kill','kick','happy','wink','poke','dance','cringe'
    ];

    /** @type {HTMLSelectElement} */
    const typeSelect = document.getElementById('typeSelect');
    /** @type {HTMLSelectElement} */
    const sourceSelect = document.getElementById('sourceSelect');
    /** @type {HTMLSelectElement} */
    const categorySelect = document.getElementById('categorySelect');
    /** @type {HTMLButtonElement} */
    const loadBtn = document.getElementById('loadBtn');
    /** @type {HTMLElement} */
    const grid = document.getElementById('grid');
    /** @type {HTMLElement} */
    const loadingEl = document.getElementById('loading');
    /** @type {HTMLElement} */
    const errorBox = document.getElementById('errorBox');
    /** @type {HTMLElement} */
    const countText = document.getElementById('countText');
    /** @type {HTMLElement} */
    const contextText = document.getElementById('contextText');

    /** @type {HTMLElement} */
    const sentinel = document.getElementById('scrollSentinel');

    let excludeSet = new Set();
    let loadedCount = 0;
    let currentType = 'nsfw';
    let currentSource = 'both'; // both | pics | im
    let currentCategory = 'waifu';
    let isLoading = false;
    let observer = null;
    let waifuImTags = null; // cached tags full
    // Unified options: [{name, sources:['pics'|'im'|both]}]
    let unifiedOptions = [];

    function buildUnifiedOptions() {
        const picsSet = new Set(CATEGORIES.map(n => n.toLowerCase()));
        const imSet = new Set();
        if (waifuImTags && (waifuImTags.versatile || waifuImTags.nsfw)) {
            const names = [
                ...(waifuImTags.versatile || []),
                ...(waifuImTags.nsfw || []),
            ];
            for (const n of names) imSet.add(String(n).toLowerCase());
        }
        const allNames = new Set([...picsSet, ...imSet]);
        const result = [];
        for (const n of allNames) {
            const hasPics = picsSet.has(n);
            const hasIm = imSet.has(n);
            const sources = [];
            if (hasPics) sources.push('pics');
            if (hasIm) sources.push('im');
            result.push({ name: n, sources });
        }
        result.sort((a,b)=> a.name.localeCompare(b.name));
        unifiedOptions = result;
    }

    function populateCategories() {
        categorySelect.innerHTML = '';
        const groupMerged = document.createElement('optgroup');
        groupMerged.label = 'Categories / Tags';
        for (const item of unifiedOptions) {
            const opt = document.createElement('option');
            opt.value = item.name;
            const labelSuffix = item.sources.length === 2 ? ' (both)' : item.sources[0] === 'pics' ? ' (pics)' : ' (im)';
            opt.textContent = item.name + labelSuffix;
            categorySelect.appendChild(opt);
        }
        categorySelect.value = unifiedOptions.find(o=>o.name==='waifu') ? 'waifu' : (unifiedOptions[0]?.name || 'waifu');
    }

    function setLoading(loading) {
        isLoading = loading;
        loadingEl.style.display = loading ? 'inline-flex' : 'none';
        loadBtn.disabled = loading;
        errorBox.style.display = 'none';
    }

    function setError(message) {
        errorBox.textContent = message;
        errorBox.style.display = 'block';
    }

    function updateStatus() {
        countText.innerHTML = `Loaded: <b>${loadedCount}</b>`;
        contextText.innerHTML = `Type: <b>${currentType}</b>, Source: <b>${currentSource}</b>, Category/Tag: <b>${currentCategory}</b>`;
    }

    async function fetchMany(type, category, exclude) {
        const endpoint = `${API_BASE}/many/${encodeURIComponent(type)}/${encodeURIComponent(category)}`;
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exclude: Array.from(exclude) })
        });
        if (!res.ok) {
            throw new Error(`Request failed: ${res.status}`);
        }
        const data = await res.json();
        if (!data || !Array.isArray(data.files)) {
            throw new Error('Unexpected API response');
        }
        return data.files;
    }

    async function fetchWaifuIm(tagName, type) {
        const params = new URLSearchParams();
        params.append('is_nsfw', String(type === 'nsfw'));
        params.append('gif', 'false');
        params.append('included_tags', tagName);
        params.append('amount', '30');
        const url = `https://api.waifu.im/search?${params.toString()}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`waifu.im failed: ${res.status}`);
        const data = await res.json();
        const images = Array.isArray(data?.images) ? data.images : [];
        const urls = images
            .map(img => img?.url || img?.image || img?.source)
            .filter(Boolean);
        return urls;
    }

    function clearGridAndState() {
        grid.innerHTML = '';
        excludeSet = new Set();
        loadedCount = 0;
        updateStatus();
    }

    function createCard(url) {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener';

        const img = document.createElement('img');
        img.loading = 'lazy';
        img.src = url;
        img.alt = 'waifu.pics image';
        a.appendChild(img);

        const card = document.createElement('div');
        card.className = 'card';
        card.appendChild(a);

        const badge = document.createElement('div');
        badge.className = 'urlBadge';
        badge.title = url;
        badge.textContent = url;
        card.appendChild(badge);

        return card;
    }

    function renderImages(urls, append) {
        const fragment = document.createDocumentFragment();
        let newItems = 0;
        for (const url of urls) {
            if (excludeSet.has(url)) continue; // extra safety
            excludeSet.add(url);
            fragment.appendChild(createCard(url));
            newItems++;
        }
        if (!append) {
            grid.innerHTML = '';
        }
        grid.appendChild(fragment);
        loadedCount += newItems;
        updateStatus();
    }

    async function handleLoad(replace) {
        if (isLoading) return;
        try {
            setLoading(true);
            currentType = typeSelect.value;
            currentSource = sourceSelect.value;
            currentCategory = categorySelect.value;
            updateStatus();

            if (replace) {
                clearGridAndState();
            }

            const option = unifiedOptions.find(o => o.name === currentCategory);
            const allowedSources = (option?.sources || ['pics','im'])
                .filter(s => currentSource === 'both' ? true : s === currentSource);

            const requests = [];
            if (allowedSources.includes('pics')) {
                requests.push(fetchMany(currentType, currentCategory, excludeSet).catch(()=>[]));
            }
            if (allowedSources.includes('im')) {
                requests.push(fetchWaifuIm(currentCategory, currentType).catch(()=>[]));
            }
            const results = await Promise.all(requests);
            const merged = ([]).concat(...results);
            const uniqueNew = merged.filter(u => !excludeSet.has(u));
            if (uniqueNew.length === 0) {
                setError('No new images returned. Try Load more again.');
            }
            renderImages(uniqueNew, !replace);
        } catch (err) {
            setError(err && err.message ? err.message : 'Failed to fetch images');
        } finally {
            setLoading(false);
        }
    }

    async function loadWaifuImTags() {
        try {
            const res = await fetch('https://api.waifu.im/tags?full=true');
            if (res.ok) {
                waifuImTags = await res.json();
            }
        } catch (_) {
            // ignore, leave tags null
        }
    }

    function startObserver() {
        if (!observer && sentinel) {
            observer = new IntersectionObserver((entries) => {
                if (entries[0]?.isIntersecting) {
                    handleLoad(false);
                }
            }, { rootMargin: '600px 0px' });
            observer.observe(sentinel);
        }
    }

    // Wire up UI
    (async function init() {
        await loadWaifuImTags();
        buildUnifiedOptions();
        populateCategories();
        updateStatus();
        startObserver();
    })();

    typeSelect.addEventListener('change', () => {
        currentType = typeSelect.value;
        updateStatus();
    });
    sourceSelect.addEventListener('change', () => {
        currentSource = sourceSelect.value;
        updateStatus();
    });
    categorySelect.addEventListener('change', () => {
        currentCategory = categorySelect.value;
        updateStatus();
    });
    loadBtn.addEventListener('click', () => handleLoad(true));
})();


