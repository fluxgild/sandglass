//! 从已校验的原件或留存副本读取预览。只读内存，不解包到磁盘，不打开外部资源。
use super::{Failure, ResultView};
use calamine::{Data, DataRef, Reader, SheetType, SheetVisible, Xlsx};
use roxmltree::{Document, ParsingOptions};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io::{Cursor, Read},
    path::Path,
};
use zip::ZipArchive;

const MB: usize = 1024 * 1024;
const MAX_INPUT: usize = 24 * MB;
const MAX_EXPANDED: u128 = 64 * MB as u128;
const MAX_XML: u64 = (8 * MB) as u64;
const MAX_ROWS: usize = 200;
const MAX_COLS: usize = 50;
const MAX_TEXT: usize = 512 * 1024;
type Archive<'a> = ZipArchive<Cursor<&'a [u8]>>;

pub(super) fn preview(path: &Path, kind: &str) -> Result<ResultView, Failure> {
    let file = File::open(path)?;
    if matches!(kind, "csv" | "tsv") {
        // 限制单条超长记录或一整行分隔符引起的内存分配。
        let mut data = Vec::new();
        file.take(MAX_TEXT as u64 + 1).read_to_end(&mut data)?;
        return delimited(&data, kind);
    }
    let data = read_package(file)?;
    let mut zip = archive(&data)?;
    match kind {
        "xlsx" => workbook(&data),
        "pptx" | "docx" => document(&mut zip, kind == "pptx", &data),
        _ => Err(Failure::Unsupported),
    }
}

fn read_package(file: File) -> Result<Vec<u8>, Failure> {
    if file.metadata()?.len() > MAX_INPUT as u64 {
        return Err(Failure::OfficeLimit);
    }
    let mut data = Vec::new();
    file.take(MAX_INPUT as u64 + 1).read_to_end(&mut data)?;
    if data.len() > MAX_INPUT {
        return Err(Failure::OfficeLimit);
    }
    Ok(data)
}

fn archive(data: &[u8]) -> Result<Archive<'_>, Failure> {
    let mut zip = ZipArchive::new(Cursor::new(data)).map_err(|_| Failure::OfficeInvalid)?;
    if zip.len() > 4096 {
        return Err(Failure::OfficeLimit);
    }
    if let Some(size) = zip.decompressed_size() {
        if size > MAX_EXPANDED {
            return Err(Failure::OfficeLimit);
        }
    } else {
        // 流式 ZIP 将大小写在数据之后。按实际展开量核对，不放宽总预算。
        let mut remaining = MAX_EXPANDED as u64;
        for i in 0..zip.len() {
            let entry = zip.by_index(i).map_err(|_| Failure::OfficeInvalid)?;
            let size = entry.size();
            if size > remaining {
                return Err(Failure::OfficeLimit);
            }
            let actual = std::io::copy(&mut entry.take(size + 1), &mut std::io::sink())
                .map_err(|_| Failure::OfficeInvalid)?;
            if actual != size {
                return Err(Failure::OfficeInvalid);
            }
            remaining -= actual;
        }
    }
    Ok(zip)
}

// 排版与文字必须来自同一版。二次读取仍需检查包体，不能相信前端给的摘要。
pub(super) fn layout(path: &Path, kind: &str, revision: &str) -> Result<Vec<u8>, Failure> {
    let data = read_package(File::open(path)?)?;
    if format!("{:x}", Sha256::digest(&data)) != revision {
        return Err(Failure::Changed);
    }
    let mut zip = archive(&data)?;
    let main = if kind == "docx" {
        "word/document.xml"
    } else {
        "ppt/presentation.xml"
    };
    if zip.index_for_name(main).is_none() {
        return Err(Failure::OfficeInvalid);
    }
    // PPTX 的 worker 自带解压硬上限。Word 会在 WebView 建 DOM，先限制实际
    // 展开量与 XML 规模，避免只校验 ZIP 目录里的声明值。
    if kind == "docx" {
        let mut budget = 12 * MB as u64;
        for i in 0..zip.len() {
            let entry = zip.by_index(i).map_err(|_| Failure::OfficeInvalid)?;
            let size = entry.size();
            let mut limited = entry.take(size + 1);
            let name = limited
                .get_ref()
                .name()
                .map_err(|_| Failure::OfficeInvalid)?;
            if name.ends_with(".xml") || name.ends_with(".rels") {
                if size > budget || size > MAX_XML || (name == main && size > 3 * MB as u64) {
                    return Err(Failure::OfficeLimit);
                }
                budget -= size;
                let mut source = String::new();
                limited
                    .read_to_string(&mut source)
                    .map_err(|_| Failure::OfficeInvalid)?;
                if source.len() as u64 != size {
                    return Err(Failure::OfficeInvalid);
                }
                parse(&source)?;
            } else if std::io::copy(&mut limited, &mut std::io::sink())? != size {
                return Err(Failure::OfficeInvalid);
            }
        }
    }
    Ok(data)
}

fn xml(zip: &mut Archive, name: &str) -> Result<String, Failure> {
    let entry = zip.by_name(name).map_err(|_| Failure::OfficeInvalid)?;
    if entry.size() > MAX_XML {
        return Err(Failure::OfficeLimit);
    }
    let mut s = String::new();
    entry
        .take(MAX_XML + 1)
        .read_to_string(&mut s)
        .map_err(|_| Failure::OfficeInvalid)?;
    if s.len() as u64 > MAX_XML {
        return Err(Failure::OfficeLimit);
    }
    Ok(s)
}

fn parse(xml: &str) -> Result<Document<'_>, Failure> {
    Document::parse_with_options(
        xml,
        ParsingOptions {
            nodes_limit: 200_000,
            ..Default::default()
        },
    )
    .map_err(|e| {
        if matches!(e, roxmltree::Error::NodesLimitReached) {
            Failure::OfficeLimit
        } else {
            Failure::OfficeInvalid
        }
    })
}

// 按演示文稿的关系表还原放映顺序，不能按 slide1、slide2 等文件名排序。
fn slides(zip: &mut Archive) -> Result<Vec<String>, Failure> {
    let rels = xml(zip, "ppt/_rels/presentation.xml.rels")?;
    let doc = parse(&rels)?;
    let mut paths = HashMap::new();
    for rel in doc.descendants().filter(|n| n.has_tag_name("Relationship")) {
        if let (Some(id), Some(target)) = (rel.attribute("Id"), rel.attribute("Target")) {
            let name = target.strip_prefix("/ppt/").unwrap_or(target);
            if name.starts_with("slides/")
                && name.ends_with(".xml")
                && name.len() <= 256
                && rel.attribute("TargetMode") != Some("External")
            {
                paths.insert(id, name);
            }
        }
    }
    let order = xml(zip, "ppt/presentation.xml")?;
    let doc = parse(&order)?;
    let mut seen = std::collections::HashSet::new();
    let mut names = vec![];
    // 扩展中的分节表也含 sldId，但只是引用，不是新的放映页。
    let list = doc
        .root_element()
        .children()
        .find(|n| n.has_tag_name("sldIdLst"))
        .ok_or(Failure::OfficeInvalid)?;
    for slide in list.children().filter(|n| n.has_tag_name("sldId")) {
        let name = slide
            .attributes()
            .find(|a| a.name() == "id" && a.namespace().is_some())
            .and_then(|id| paths.get(id.value()))
            .ok_or(Failure::OfficeInvalid)?;
        if !seen.insert(*name) {
            return Err(Failure::OfficeInvalid);
        }
        names.push(format!("ppt/{name}"));
        if names.len() > 100 {
            break;
        }
    }
    if names.is_empty() {
        return Err(Failure::OfficeInvalid);
    }
    Ok(names)
}

fn document(zip: &mut Archive, ppt: bool, data: &[u8]) -> Result<ResultView, Failure> {
    let names = if ppt {
        slides(zip)?
    } else {
        vec!["word/document.xml".to_string()]
    };
    let mut pages = vec![];
    let mut truncated = names.len() > 100;
    let mut remaining = MAX_TEXT;
    let mut lines = 0;
    for name in names.iter().take(100) {
        let source = xml(zip, name)?;
        let doc = parse(&source)?;
        let mut page = vec![];
        // 文本框也会嵌套段落，只遍历一次，避免内层正文被重复收录。
        let mut line = String::new();
        for el in doc
            .descendants()
            .filter(|el| el.is_element())
            .chain(std::iter::once(doc.root()))
        {
            match el.tag_name().name() {
                "t" => line.push_str(el.text().unwrap_or("")),
                "tab" => line.push('\t'),
                "br" | "cr" => line.push('\n'),
                _ => {}
            }
            if !el.has_tag_name("p") && !el.is_root() {
                continue;
            }
            if line.trim().is_empty() {
                line.clear();
                continue;
            }
            if line.len() > remaining || lines >= 3000 {
                truncated = true;
                remaining = 0;
                break;
            }
            remaining -= line.len();
            lines += 1;
            page.push(std::mem::take(&mut line));
        }
        pages.push(page);
        if remaining == 0 {
            truncated = true;
            break;
        }
    }
    Ok(ResultView::Document {
        slides: ppt,
        revision: format!("{:x}", Sha256::digest(data)),
        pages,
        truncated,
    })
}

#[derive(Serialize)]
pub struct Sheet {
    name: String,
    rows: Vec<(u32, Vec<String>)>,
}

fn delimited(data: &[u8], kind: &str) -> Result<ResultView, Failure> {
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(if kind == "csv" { b',' } else { b'\t' })
        .has_headers(false)
        .flexible(true)
        .from_reader(data);
    let mut rows = vec![];
    let mut truncated = data.len() > MAX_TEXT;
    let mut line = csv::ByteRecord::new();
    while reader
        .read_byte_record(&mut line)
        .map_err(|_| Failure::OfficeInvalid)?
    {
        if rows.len() >= MAX_ROWS || reader.position().byte() > MAX_TEXT as u64 {
            truncated = true;
            break;
        }
        let line = csv::StringRecord::from_byte_record(std::mem::take(&mut line))
            .map_err(|_| Failure::OfficeInvalid)?;
        if line.as_slice().contains('\0') {
            return Err(Failure::OfficeInvalid);
        }
        truncated |= line.len() > MAX_COLS;
        rows.push((
            rows.len() as u32 + 1,
            line.iter().take(MAX_COLS).map(str::to_owned).collect(),
        ));
    }
    Ok(ResultView::Table {
        sheets: vec![Sheet {
            name: kind.to_uppercase(),
            rows,
        }],
        truncated,
    })
}

fn display(value: &DataRef) -> String {
    if let DataRef::DateTime(t) = value {
        if t.is_datetime() {
            let (y, m, d, h, min, s, _) = t.to_ymd_hms_milli();
            let date = format!("{y:04}-{m:02}-{d:02}");
            if (h, min, s) == (0, 0, 0) {
                return date;
            }
            return format!("{date} {h:02}:{min:02}:{s:02}");
        }
    }
    Data::from(value.clone()).to_string()
}

fn workbook(data: &[u8]) -> Result<ResultView, Failure> {
    let mut book = Xlsx::new(Cursor::new(data)).map_err(|_| Failure::OfficeInvalid)?;
    let visible: Vec<_> = book
        .sheets_metadata()
        .iter()
        .filter(|s| s.typ == SheetType::WorkSheet && s.visible == SheetVisible::Visible)
        .map(|s| s.name.clone())
        .collect();
    if visible.is_empty() {
        return Err(Failure::OfficeInvalid);
    }
    let mut truncated = visible.len() > 16;
    let mut remaining = MAX_TEXT;
    let mut sheets = vec![];
    for name in visible.into_iter().take(16) {
        let mut rows: Vec<(u32, Vec<String>)> = vec![];
        // 逐个读取非空单元格。远处孤立的单元格不能导致按整张表的尺寸分配内存。
        let mut reader = book
            .worksheet_cells_reader(&name)
            .map_err(|_| Failure::OfficeInvalid)?;
        while let Some(cell) = reader.next_cell().map_err(|_| Failure::OfficeInvalid)? {
            let (row, col) = cell.get_position();
            if matches!(cell.get_value(), DataRef::Empty) {
                continue;
            }
            if col as usize >= MAX_COLS {
                truncated = true;
                continue;
            }
            let value = display(cell.get_value());
            if value.len() > remaining {
                truncated = true;
                remaining = 0;
                break;
            }
            remaining -= value.len();
            let row = row.checked_add(1).ok_or(Failure::OfficeInvalid)?;
            if rows.last().is_none_or(|r| r.0 != row) {
                if rows.len() >= MAX_ROWS {
                    truncated = true;
                    break;
                }
                rows.push((row, vec![]));
            }
            let cells = &mut rows.last_mut().unwrap().1;
            let index = col as usize;
            if cells.len() <= index {
                cells.resize(index + 1, String::new());
            }
            cells[index] = value;
        }
        sheets.push(Sheet { name, rows });
        if remaining == 0 {
            truncated = true;
            break;
        }
    }
    Ok(ResultView::Table { sheets, truncated })
}

#[cfg(test)]
mod tests;
