from runtime_blog.builder import fingerprint_assets


def test_fingerprints(tmp_path):
    src = tmp_path / "assets/js/a.js"
    src.parent.mkdir(parents=True)
    page = tmp_path / "index.html"
    paths = []
    for body in ("one", "two"):
        src.write_text(body)
        page.write_text('<script src="/assets/js/a.js?v=2"></script>')
        fingerprint_assets(tmp_path)
        url = page.read_text().split('"')[1]
        assert (tmp_path / url[1:]).read_text() == body
        paths.append(url)
        for other in src.parent.glob("a.*.js"):
            other.unlink()
    assert paths[0] != paths[1]
