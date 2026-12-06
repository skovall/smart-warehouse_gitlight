(function (root) {
    const compare = (a, b) => {
        const aa = String(a).toUpperCase().match(/\d+|\D+/g) || [];
        const bb = String(b).toUpperCase().match(/\d+|\D+/g) || [];
        for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
            const numeric = /^\d+$/.test(aa[i]) && /^\d+$/.test(bb[i]);
            const x = numeric ? Number(aa[i]) : aa[i];
            const y = numeric ? Number(bb[i]) : bb[i];
            if (x < y) return -1;
            if (x > y) return 1;
        }
        return aa.length - bb.length;
    };
    root.AddressOrder = { compare };
    if (typeof module !== 'undefined') module.exports = root.AddressOrder;
})(typeof globalThis !== 'undefined' ? globalThis : this);
