// Общие правила для таблицы на экране и CSV (совместим с Excel).
const CellReport = (() => {
    const headers = ['Наименование товара', 'Количество', 'Номер ячейки склада'];
    function items(state, address) {
        const names = new Map(state.products.map(p => [Number(p.id), p.name]));
        return state.stocks.filter(s => s.address === address && Number(s.qty) > 0)
            .map(s => ({name:names.get(Number(s.product_id)) || 'Товар №'+s.product_id, qty:Number(s.qty), address:s.address}))
            .sort((a,b)=>a.name.localeCompare(b.name,'ru'));
    }
    function values(row) { return [row.name, row.qty, row.address]; }
    function quote(value) {
        let text=String(value ?? '');
        // Не даём Excel интерпретировать текстовые значения как формулы.
        if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text="'"+text;
        return '"'+text.replace(/"/g,'""')+'"';
    }
    function csvTable(columns, rows) { return '\uFEFF'+[columns,...rows].map(r=>r.map(quote).join(';')).join('\r\n')+'\r\n'; }
    function csv(rows) { return csvTable(headers, rows.map(values)); }
    return {headers,items,values,csv,csvTable};
})();
if (typeof module !== 'undefined' && module.exports) module.exports=CellReport;
