import sys, openpyxl
for f in sys.argv[1:]:
    wb = openpyxl.load_workbook(f, read_only=True)
    for ws in wb.worksheets:
        rows = list(ws.iter_rows(values_only=True))
        print('==', f.split('/')[-1], ws.title, len(rows))
        for r in rows[:5] + rows[-3:]:
            print([c for c in r if c is not None])
