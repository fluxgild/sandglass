use super::*;
use std::io::Write;

fn package(kind: &str, parts: &[(&str, &str)]) -> Result<ResultView, Failure> {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(format!("草稿 01.{kind}"));
    write_package(&path, parts);
    preview(&path, kind)
}

fn write_package(path: &Path, parts: &[(&str, &str)]) {
    let mut zip = zip::ZipWriter::new(File::create(path).unwrap());
    for (name, xml) in parts {
        zip.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
    }
    drop(zip.finish().unwrap());
}

#[test]
fn layout_binds_to_the_original_revision_even_for_extensionless_copies() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("留存 副本");
    write_package(&path, &[("word/document.xml", "<p><t>初稿</t></p>")]);
    let ResultView::Document { revision, .. } = preview(&path, "docx").unwrap() else {
        panic!()
    };
    assert_eq!(
        layout(&path, "docx", &revision).unwrap(),
        std::fs::read(&path).unwrap()
    );
    assert_eq!(
        layout(&path, "pptx", &revision),
        Err(Failure::OfficeInvalid)
    );
    write_package(&path, &[("word/document.xml", "<p><t>改稿</t></p>")]);
    assert_eq!(layout(&path, "docx", &revision), Err(Failure::Changed));
}

#[test]
fn unsafe_or_large_word_parts_keep_the_text_preview() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("表格.docx");
    for (part, xml, reason) in [
        (
            "word/styles.xml",
            "<!DOCTYPE d><d/>".to_owned(),
            Failure::OfficeInvalid,
        ),
        (
            "word/document.xml",
            format!("<p><t>文字</t>{}</p>", " ".repeat(3 * MB)),
            Failure::OfficeLimit,
        ),
    ] {
        let mut parts = vec![(part, xml.as_str())];
        if part != "word/document.xml" {
            parts.push(("word/document.xml", "<p><t>文字</t></p>"));
        }
        write_package(&path, &parts);
        let ResultView::Document {
            revision, pages, ..
        } = preview(&path, "docx").unwrap()
        else {
            panic!()
        };
        assert_eq!(pages[0], ["文字"]);
        assert_eq!(layout(&path, "docx", &revision), Err(reason));
    }
}

#[test]
fn word_runs_breaks_and_entities_are_text_only() {
    let result=package("docx",&[("word/document.xml",
        r#"<w:document xmlns:w="word"><w:body><w:p><w:r><w:t>组 A &amp; </w:t></w:r><w:r><w:t>B</w:t><w:br/><w:t>&lt;img&gt;</w:t></w:r></w:p><w:p><w:r><w:t>下一段</w:t></w:r></w:p></w:body></w:document>"#)]).unwrap();
    let ResultView::Document {
        slides: false,
        pages,
        truncated: false,
        ..
    } = result
    else {
        panic!()
    };
    assert_eq!(pages[0], ["组 A & B\n<img>", "下一段"]);
}

#[test]
fn streamed_packages_with_data_descriptors_can_show_layout() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("流式报告.docx");
    let mut zip = zip::ZipWriter::new_stream(File::create(&path).unwrap());
    zip.start_file(
        "word/document.xml",
        zip::write::SimpleFileOptions::default(),
    )
    .unwrap();
    zip.write_all(b"<p><t>stream</t></p>").unwrap();
    drop(zip.finish().unwrap());
    let bytes = std::fs::read(&path).unwrap();
    assert!(ZipArchive::new(Cursor::new(&bytes))
        .unwrap()
        .decompressed_size()
        .is_none());
    let ResultView::Document {
        revision, pages, ..
    } = preview(&path, "docx").unwrap()
    else {
        panic!()
    };
    assert_eq!(pages[0], ["stream"]);
    assert_eq!(layout(&path, "docx", &revision).unwrap(), bytes);
}

#[test]
fn presentation_uses_show_order_without_recounting_section_entries() {
    let result=package("pptx",&[
        ("ppt/presentation.xml", r#"<p:presentation xmlns:p="pml" xmlns:r="rel" xmlns:p14="pml14">
          <p:sldIdLst><p:sldId id="51" r:id="B"/><p:sldId id="52" r:id="A"/></p:sldIdLst>
          <p:extLst><p:ext><p14:sectionLst><p14:section name="第一节"><p14:sldIdLst>
            <p14:sldId id="51"/><p14:sldId id="52"/>
          </p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>
        </p:presentation>"#),
        ("ppt/_rels/presentation.xml.rels",r#"<Relationships><Relationship Id="A" Target="slides/slide1.xml"/><Relationship Id="B" Target="/ppt/slides/slide8.xml"/></Relationships>"#),
        ("ppt/slides/slide1.xml","<slide/>"),
        ("ppt/slides/slide8.xml","<slide><p><t>摘要</t></p></slide>"),
    ]).unwrap();
    let ResultView::Document {
        slides: true,
        pages,
        ..
    } = result
    else {
        panic!()
    };
    assert_eq!(pages.len(), 2);
    assert_eq!(pages[0], ["摘要"]);
    assert!(pages[1].is_empty());
}

#[test]
fn workbook_respects_sheet_names_sparse_coordinates_and_cached_values() {
    let result=package("xlsx",&[
        ("[Content_Types].xml","<Types/>"),
        ("_rels/.rels",r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#),
        ("xl/workbook.xml",r#"<workbook xmlns:r="rel"><sheets><sheet name="实验" sheetId="1" r:id="rId1"/><sheet name="合计" sheetId="2" r:id="rId2"/></sheets></workbook>"#),
        ("xl/_rels/workbook.xml.rels",r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>"#),
        ("xl/worksheets/sheet1.xml",r#"<worksheet><sheetData><row r="10"><c r="B10" t="inlineStr"><is><t>组 A</t></is></c><c r="C10"><f>1+1</f><v>2</v></c></row><row r="1048576"><c r="XFD1048576"><v>4</v></c></row></sheetData></worksheet>"#),
        ("xl/worksheets/sheet2.xml",r#"<worksheet><sheetData><row r="1"><c r="A1"><v>12</v></c></row></sheetData></worksheet>"#),
    ]).unwrap();
    let ResultView::Table {
        sheets,
        truncated: true,
    } = result
    else {
        panic!()
    };
    assert_eq!(sheets[0].name, "实验");
    assert_eq!(
        sheets[0].rows,
        vec![(10, vec![String::new(), "组 A".into(), "2".into()])]
    );
    assert_eq!(sheets[1].rows[0].1, ["12"]);
}

#[test]
fn delimited_handles_bom_quoted_lines_tabs_and_row_cap() {
    let ResultView::Table { sheets, .. } =
        delimited("\u{feff}标题,\"a,b\"\n\"多\n行\",=1+2".as_bytes(), "csv").unwrap()
    else {
        panic!()
    };
    assert_eq!(sheets[0].rows[0].1, ["标题", "a,b"]);
    assert_eq!(sheets[0].rows[1].1, ["多\n行", "=1+2"]);
    let ResultView::Table {
        sheets,
        truncated: true,
    } = delimited("x\ty\n".repeat(201).as_bytes(), "tsv").unwrap()
    else {
        panic!()
    };
    assert_eq!(sheets[0].rows.len(), 200);
    assert_eq!(sheets[0].rows[0].1, ["x", "y"]);
}

#[test]
fn rejects_invalid_and_oversized_input() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("large.xlsx");
    let f = File::create(&path).unwrap();
    assert!(matches!(
        preview(&path, "xlsx"),
        Err(Failure::OfficeInvalid)
    ));
    f.set_len(MAX_INPUT as u64 + 1).unwrap();
    assert!(matches!(preview(&path, "xlsx"), Err(Failure::OfficeLimit)));
    assert!(matches!(
        package(
            "docx",
            &[("word/document.xml", "<!DOCTYPE foo [<!ENTITY x 'a'>]><p/>")]
        ),
        Err(Failure::OfficeInvalid)
    ));
}
