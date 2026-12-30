"""Optional offline checks. Install Playwright first, then choose TEST_ENGINE."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parent
CASES=ROOT/"examples"
ENGINE=os.getenv("TEST_ENGINE","chromium")
URL="https://streamloom.test/"

def run(pw):
    browser=getattr(pw,ENGINE).launch(executable_path=os.getenv(ENGINE.upper()+"_PATH") or None)
    requests=[]
    def route(r):
        if r.request.url.split("#",1)[0]==URL:
            r.fulfill(body=(ROOT/"index.html").read_bytes(),content_type="text/html;charset=utf-8")
        elif r.request.url.startswith("blob:"):
            r.continue_()
        else:
            requests.append(r.request.url[:60])
            r.abort()

    ctx=browser.new_context(offline=ENGINE=="chromium",accept_downloads=True,locale="en-US",viewport={"width":1330,"height":905})
    ctx.route("**/*",route)
    page=ctx.new_page()
    page.set_default_timeout(5500)
    errors=[]
    page.on("pageerror",lambda err:errors.append(str(err)[:140]))
    page.on("dialog",lambda dialog:(errors.append("dialog"),dialog.dismiss()))
    get=page.locator
    def click(s):
        get(s).click()
    def visible(s):
        expect(get(s)).to_be_visible()
    def readback(button):
        with page.expect_download() as event:
            click(button)
        return event.value.path().read_bytes()
    def export(filename):
        counts=readback("#exportBtn")
        assert json.loads(counts)==json.loads((CASES/(filename+".counts.json")).read_bytes())
    def fullwidth():
        assert not page.evaluate("document.documentElement.scrollWidth > innerWidth+1")

    page.goto(URL+"#compare")
    visible("#analysis")
    expect(get("#outcome")).to_contain_text("Different calls")
    expect(get("#outcome strong")).to_have_text("1")
    expect(get("#fields button")).to_have_count(2)
    expect(get("#matrix tbody tr")).to_have_count(4)
    expect(get("#detail mark")).to_have_text(["2","3"])
    export("parcel-messages")
    click("#field-0")
    expect(get("#matchStatus")).to_contain_text("2 / 2")
    expect(get("#field-0")).to_be_focused()
    expect(get("#outcome strong")).to_have_text("1")
    click("#field-1")
    expect(get("#matrix tbody tr")).to_have_count(1)
    click("#restore")
    click("#jumpA")
    expect(get(".originEvent")).to_have_count(2)
    expect(get(".snippet mark")).to_have_text("90071992547409")
    get(".originEvent").last.click()
    expect(get(".snippet mark")).to_have_text("92")
    expect(get(".events .picked span")).to_have_text("7")
    click("#body summary")
    assert "demo_chat" in get("#body details pre").inner_text()
    page.keyboard.press("Escape")
    expect(get("#jumpA")).to_be_focused()
    click("#jumpB")
    get(".originEvent").last.click()
    expect(get(".snippet mark")).to_have_text("93")
    expect(get(".events .picked span")).to_have_text("35")
    click("#close")
    click("#lang")
    expect(get("html")).to_have_attribute("lang","zh-CN")
    expect(get("#headline")).to_contain_text("柜子")
    click("#studio")
    expect(get("#matrix tbody tr")).to_have_count(8)
    export("studio")
    for j in range(3):
        get("#field-"+str(j)).press("Space")
        expect(get("#matchStatus")).to_contain_text("4 / 4")
        expect(get("#matrix tbody tr")).to_have_count(4)
        click("#restore")
    get("#matrix .cell").last.click()
    expect(get("#detailTitle")).to_be_focused()
    fullwidth()
    click("#cut")
    visible("#review")
    expect(get("#analysis")).to_be_hidden()
    expect(get("#review")).to_contain_text("空行")
    export("parcel-cut")
    click("#fixed")
    export("parcel-responses")
    expect(get("#outcome")).to_contain_text("仅顺序变化")
    get("#which").select_option(index=1)
    expect(get("#toolCount")).to_contain_text("1 / 1")
    click("#inspectA")
    expect(get(".events")).to_contain_text("[DONE]")
    click("#close")
    click("#parcel")
    expect(get("#matchStatus")).to_contain_text("0 / 2")
    click("#importBtn")
    expect(get("#inputA")).to_have_value("")
    click("#apply")
    expect(get("#modal .error")).to_contain_text("长度")
    get("#fileA").set_input_files(str(CASES/"parcel-chat.sse"))
    get("#fileB").set_input_files(str(CASES/"parcel-messages.sse"))
    expect(get("#inputA")).to_have_value((CASES/"parcel-chat.sse").read_text(encoding="utf-8"))
    expect(get("#inputB")).to_have_value((CASES/"parcel-messages.sse").read_text(encoding="utf-8"))
    click("#apply")
    visible("#wipe")
    export("parcel-messages")
    click("#importBtn")
    get("#fileB").set_input_files({"name":"hidden.sse","mimeType":"text/plain","buffer":b"\xfe"})
    expect(get("#modal .error")).to_contain_text("UTF-8")
    expect(get("#inputB")).to_have_value("")
    click("#close")
    export("parcel-messages")
    click("#importBtn")
    sensitive="DUMMY_PRIVATE_547"
    def private(value):
        tool={"index":0,"type":"function","id":"private.id","function":{
            "name":sensitive+"<svg onload=alert(1)>","arguments":json.dumps({
                sensitive+"<b>":value,"name":"<iframe>","z":0 if value==9 else 1})}}
        return "data: "+json.dumps({"choices":[{"index":0,"delta":{"tool_calls":[tool]},"finish_reason":"tool_calls"}]})+"\n\n"
    for side,val in (("A",9),("B",10)):
        get("#input"+side).fill(private(val))
    click("#apply")
    expect(get("#which option:checked")).to_have_text(sensitive+"<svg onload=alert(1)>")
    assert get("#which").input_value()=="0"
    assert sensitive in get("#delta").inner_text()
    click("#swapField")
    expect(get("#delta .path code")).to_have_text("/z")
    assert get("#compare svg,#compare iframe,#compare [onload]").count()==0
    text=readback("#exportBtn")
    assert sensitive.encode() not in text and b"iframe" not in text and b"private.id" not in text
    assert json.loads(text)["verdict"]=="different"
    assert not page.evaluate("localStorage.length||sessionStorage.length")
    click("#wipe")
    assert sensitive not in get("body").text_content()
    click("#goInspect")
    get("#sample").select_option("anthropic")
    click("#load")
    expect(get("#status")).to_contain_text("未完成 1")
    click("#lang")
    expect(get("#status")).to_contain_text("1 incomplete")
    click("#clear")
    expect(get("#capture")).to_have_value("")
    get("#file").set_input_files(str(CASES/"interleaved.sse"))
    expect(get("#status")).to_contain_text("2 complete")
    get(".call").nth(1).get_by_text("Event trace",exact=False).click()
    get(".trace:visible button").nth(2).click()
    assert "Oslo" in get("#capture").evaluate("n=>n.value.slice(n.selectionStart,n.selectionEnd)")
    click("#results>details summary")
    assert json.loads(readback("#results>details button"))["byStatus"]["complete"]==2
    click("#tryDiff")
    click("#helpBtn")
    visible("#modal")
    # Two editor actions in one event turn. A late close event must not clear the new dialog.
    page.evaluate("() => {document.getElementById('close').click();document.getElementById('importBtn').click()}")
    get("#inputA").fill("pending")
    expect(get("#inputA")).to_have_value("pending")
    click("#close")
    click("#goSDK")
    expect(get("#sdkTitle")).to_contain_text("last digit")
    expect(get("#sdkPeers")).to_contain_text("2 values became one")
    expect(get("#sdkRow1")).to_have_attribute("aria-pressed","true")
    expect(get("#sdkValues mark")).to_have_text(["3","2"])
    click("#sdkDelta")
    expect(get(".originEvent")).to_have_count(2)
    get(".originEvent").last.click()
    expect(get("#modal .picked")).to_contain_text("993}")
    expect(get(".snippet mark")).to_have_text("993")
    click("#close")
    click("#sdkFinal")
    expect(get("#modal .picked")).to_contain_text("9007199254740992")
    expect(get(".originEvent")).to_have_text("Event 10 · L19")
    click("#close")
    result=json.loads(readback("#sdkExport"))
    assert result["numberAliases"]==result["coalesced"]==result["changed"]==1
    assert result["schema"]=="streamloom.handoff.v1"
    get("#sdkPeers .peer button").first.click()
    expect(get("#sdkEdit")).to_have_text("Same input values")
    click("#sdkRow1")
    click("#sdkValues .explain button")
    expect(get("#sdkOverview .score")).to_contain_text("Values preserved")
    assert json.loads(readback("#sdkExport"))["formatOnly"]==2
    click("#defaults")
    expect(get("#sdkValues .path code")).to_have_text("/locker")
    click("#sdkNext")
    expect(get("#sdkValues .path code")).to_have_text("/notify")
    expect(get("#sdkValues .token")).to_have_text(["Absent","false"])
    click("#tail")
    expect(get("#sdkReview")).to_contain_text("blank line")
    assert json.loads(readback("#sdkExport"))["verdict"]=="review"
    click("#sdkImport")
    get("#fileSDK").set_input_files(str(CASES/"sdk-strings.sse"))
    expect(get("#inputSDK")).to_have_value((CASES/"sdk-strings.sse").read_text())
    click("#apply")
    expect(get("#sdkReview")).to_be_hidden()
    expect(get("#sdkOverview .score")).to_contain_text("Values preserved")
    click("#sdkImport")
    get("#fileSDK").set_input_files({"name":"bad.sse","mimeType":"text/plain","buffer":b"\xc2"})
    expect(get("#inputSDK")).to_have_value("")
    expect(get("#modal .error")).to_contain_text("UTF-8")
    payload=(CASES/"sdk-numbers.sse").read_text().replace("find_parcel",sensitive+"<svg onload=alert(1)>").replace("locker",sensitive+"<iframe>")
    get("#inputSDK").fill(payload)
    click("#apply")
    expect(get("#sdkName")).to_contain_text(sensitive)
    assert get("#sdk svg,#sdk iframe,#sdk [onload]").count()==0
    data=readback("#sdkExport")
    assert result==json.loads(data) and sensitive.encode() not in data and b"9007199254" not in data
    click("#sdkWipe")
    assert sensitive not in get("body").text_content()
    click("#goInspect")
    get("#capture").fill(payload)
    click("#run")
    click("#moveSDK")
    expect(get("#sdkName")).to_contain_text(sensitive)
    expect(get("#capture")).to_have_value("")
    click("#sdkWipe")
    click("#goCompare")
    expect(get("#outcome")).to_contain_text("Different calls")
    page.goto(URL+"#sdk-zh")
    expect(get("#sdkTitle")).to_contain_text("包裹编号")
    click("#sdkDelta")
    expect(get(".originEvent").last).to_have_text("事件 9 · L17")
    click("#close")
    for w in (768,390,320):
        page.set_viewport_size({"width":w,"height":830})
        click("#goSDK")
        for example in ("numbers","strings","defaults","tail"):
            click("#"+example)
            fullwidth()
        click("#sdkImport")
        fullwidth()
        click("#close")
        click("#goCompare")
        for demo in ("parcel","fixed","studio","cut"):
            click("#"+demo)
            fullwidth()
        click("#importBtn")
        fullwidth()
        click("#close")
    assert not requests and not errors,(requests,errors)
    print(ENGINE,"OK · both languages, four comparisons, fragment selection, imports, 4 SDK checks, 12 downloads, privacy and mobile")
    browser.close()

if __name__=="__main__":
    with sync_playwright() as playwright:
        run(playwright)
