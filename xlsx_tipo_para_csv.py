"""Converte a planilha SENATRAN "Frota por município e tipo" em CSV longo (uf_sigla;municipio;tipo;quantidade).

Uso: uv run -q --no-project --with openpyxl python -I xlsx_tipo_para_csv.py <arquivo.xlsx> > saida.csv
"""
import csv
import sys

import openpyxl

wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
ws = wb.worksheets[0]
out = csv.writer(sys.stdout, delimiter=';', lineterminator='\n')

header = None
for row in ws.iter_rows(values_only=True):
    if row and row[0] == 'UF':
        header = [str(c).strip() for c in row]
        continue
    if header is None or not row or not isinstance(row[0], str) or len(row[0].strip()) != 2:
        continue
    uf, municipio = row[0].strip(), str(row[1]).strip()
    for nome, valor in zip(header[3:], row[3:]):  # pula UF, MUNICIPIO, TOTAL
        if valor:
            out.writerow([uf, municipio, nome, int(valor)])
