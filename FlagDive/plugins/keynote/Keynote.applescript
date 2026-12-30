-- FlagDive's Keynote adapter. Inputs are Apple event values, never script text.
on operate(argv)
    set verb to item 1 of argv
    tell application id "com.apple.Keynote"
        if verb is "themes" then return name of every theme
        set filePath to item 2 of argv
        set docToken to item 3 of argv
        if verb is "prepare" then
            activate
            set baseTheme to first theme whose name is "基本（白色）" or name is "Basic White" or name is "白色" or name is "White"
            set workDoc to make new document with properties {document theme:baseTheme, width:1920, height:1080}
            tell workDoc
                set blankLayout to first slide layout whose name is "空白" or name is "Blank"
                make new slide at end of slides with properties {base layout:blankLayout}
                delete slide 1
            end tell
            save workDoc in (POSIX file filePath)
            return {id of workDoc} & (name of every slide layout of workDoc)
        end if
        if not frontmost or (count of documents) is 0 then error "Keynote is not active"
        set workDoc to front document
        if id of workDoc is not docToken then error "Different presentation"
        if (POSIX path of (file of workDoc as alias)) is not filePath then error "Document moved"
        set pageCount to (item 4 of argv) as integer
        set expectedCount to pageCount
        if pageCount is 0 then set expectedCount to 1
        if (count of slides of workDoc) is not expectedCount then error "Unexpected page count"
        if verb is "preview" or verb is "hidePreview" then
            set dest to slide 1 of workDoc
            if not ((current slide of workDoc) is dest) then error "Different current slide"
            set expectedItems to 2
            if verb is "hidePreview" then set expectedItems to 3
            if (count of text items of dest) is not expectedItems or (count of shapes of dest) is not 0 or (body showing of dest) then error "Slide changed"
            repeat with valueText in (object text of every text item of dest)
                if (valueText as text) is not "" then error "User entered text"
            end repeat
            set visibleTitle to (verb is "preview")
            if (title showing of dest) is visibleTitle then error "Title state changed"
            if not visibleTitle and (object text of default title item of dest as text) is not "" then error "User entered a title"
            set title showing of dest to visibleTitle
            if (title showing of dest) is not visibleTitle then error "Preview was not applied"
            return "confirmed"
        end if
        if verb is "replace" then
            set dest to slide pageCount of workDoc
            if not ((current slide of workDoc) is dest) then error "Different current slide"
            if (count of text items of dest) is not 4 or (count of shapes of dest) is 0 then error "Slide changed"
            set fieldName to item 5 of argv
            set expectedTitle to item 6 of argv
            set expectedBody to item 7 of argv
            set newValue to item 8 of argv
            set occupied to {}
            repeat with x from 1 to 4
                if ((object text of text item x of dest) as text) is not "" then set end of occupied to x
            end repeat
            if (count of occupied) is not 2 then error "Slide changed"
            set headingBox to text item (item 1 of occupied) of dest
            set detailBox to text item (item 2 of occupied) of dest
            if (object text of headingBox as text) is not expectedTitle or (object text of detailBox as text) is not expectedBody then error "Text changed"
            if fieldName is "title" then
                set targetBox to headingBox
            else if fieldName is "body" then
                set targetBox to detailBox
            else
                error "Unexpected text field"
            end if
            set oldStyle to {font of object text of targetBox, size of object text of targetBox, color of object text of targetBox}
            set object text of targetBox to newValue
            set font of object text of targetBox to item 1 of oldStyle
            set size of object text of targetBox to item 2 of oldStyle
            set color of object text of targetBox to item 3 of oldStyle
            return {pageCount as text, object text of headingBox, object text of detailBox}
        end if
        if verb is "insert" then
            set layoutKind to item 5 of argv
            set heading to item 6 of argv
            set detailText to item 7 of argv
            tell workDoc
                set blankLayout to first slide layout whose name is "空白" or name is "Blank"
                if pageCount is 0 then
                    set dest to slide 1
                    if (count of text items of dest) is not 2 or (count of shapes of dest) is not 0 or (title showing of dest) or (body showing of dest) then error "Document is no longer empty"
                else
                    set dest to make new slide at end of slides with properties {base layout:blankLayout}
                end if
                set current slide to dest
            end tell
            my placeContent(dest, layoutKind, heading, detailText)
            return {(count of slides of workDoc) as text} & (object text of every text item of dest)
        end if
        if verb is "reopen" then
            if modified of workDoc then error "Document changed after save"
            close workDoc
            set workDoc to open (POSIX file filePath)
            if (POSIX path of (file of workDoc as alias)) is not filePath then error "Opened different file"
            if (count of slides of workDoc) is not pageCount then error "Saved page count differs"
        end if
        if verb is "save" or verb is "observe" or verb is "reopen" then
            if verb is "save" then save workDoc
            set contentsList to {}
            repeat with slideIndex from 1 to pageCount
                set dest to slide slideIndex of workDoc
                if (count of text items of dest) is not 4 then error "Slide changed"
                if (count of shapes of dest) is 0 then error "Missing page graphics"
                repeat with val in (object text of every text item of dest)
                    if (val as text) is not "" then set end of contentsList to (val as text)
                end repeat
            end repeat
            return contentsList
        end if
        if verb is "export" then
            if modified of workDoc then error "Document changed"
            set outPath to item 5 of argv
            export workDoc to (POSIX file outPath) as Microsoft PowerPoint
            return "exported"
        end if
        error "Unknown operation"
    end tell
end operate

-- Only editable, native Keynote objects. The model selects a composition
-- for each page. Text is passed through unmodified, including punctuation.
on placeContent(dest, layoutKind, heading, detailText)
    set xTitle to 122
    set yTitle to 252
    set wTitle to 1060
    set titleSize to 101
    set xDetail to 124
    set yDetail to 580
    set wDetail to 1020
    set detailSize to 55
    if layoutKind is "聚焦" then
        set xTitle to 702
        set xDetail to 704
        set titleSize to 90
    else if layoutKind is "并列" then
        set wTitle to 750
        set xDetail to 952
        set yDetail to 324
        set wDetail to 816
        set titleSize to 88
    else if layoutKind is "流程" then
        set yTitle to 99
        set wTitle to 1660
        set titleSize to 91
        set yDetail to 668
        set wDetail to 1640
    else if layoutKind is "收尾" then
        set xTitle to 430
        set xDetail to 432
        set wTitle to 1340
        set wDetail to 1310
    end if
    tell application id "com.apple.Keynote"
        tell dest
            set headingBox to make new text item with properties {object text:heading}
            set position of headingBox to {xTitle, yTitle}
            set width of headingBox to wTitle
            set font of object text of headingBox to "PingFangSC-Semibold"
            set color of object text of headingBox to {4500, 8350, 13400}
            set size of object text of headingBox to titleSize
            set detailBox to make new text item with properties {object text:detailText}
            set position of detailBox to {xDetail, yDetail}
            set width of detailBox to wDetail
            set font of object text of detailBox to "PingFangSC-Regular"
            set color of object text of detailBox to {14500, 19600, 24200}
            set size of object text of detailBox to detailSize
        end tell
        set maxTitle to yDetail - yTitle - 42
        if layoutKind is "并列" then set maxTitle to 620
        if layoutKind is "流程" then set maxTitle to 252
        repeat while (height of headingBox) > maxTitle and titleSize > 40
            set titleSize to titleSize - 5
            set size of object text of headingBox to titleSize
        end repeat
        repeat while (height of detailBox) > (982 - yDetail) and detailSize > 30
            set detailSize to detailSize - 3
            set size of object text of detailBox to detailSize
        end repeat
        if (height of headingBox) > maxTitle or (height of detailBox) > (982 - yDetail) then error "Text does not fit"
    end tell
    if layoutKind is "封面" then
        repeat with j from 0 to 9
            my nativeShape(dest, 1220 + 49 * j, 235 + 28 * j, 29, 396, 336, 14 + 8 * j)
        end repeat
    else if layoutKind is "聚焦" then
        repeat with j from 0 to 7
            my nativeShape(dest, 116 + 57 * j, 286 + 16 * j, 34, 442 - j * 32, 14, 16 + j * 10)
        end repeat
    else if layoutKind is "并列" then
        my nativeShape(dest, 120, 161, 185, 26, 0, 100)
        my nativeShape(dest, 948, 161, 185, 26, 0, 50)
        my nativeShape(dest, 891, 165, 3, 705, 0, 55)
    else if layoutKind is "流程" then
        repeat with j from 0 to 10
            my nativeShape(dest, 132 + 151 * j, 464 - j * 8, 110, 59 + 16 * j, 0, 22 + 7 * j)
        end repeat
    else if layoutKind is "强调" then
        repeat with j from 0 to 6
            my nativeShape(dest, 1260, 241 + j * 74, 504 - j * 44, 35, 0, 88 - 11 * j)
        end repeat
    else if layoutKind is "收尾" then
        repeat with j from 0 to 6
            my nativeShape(dest, 136 + 26 * j, 202 + 48 * j, 21, 335, 0, 26 + 11 * j)
        end repeat
    end if
end placeContent

on nativeShape(dest, x, y, w, h, r, alphaValue)
    tell application id "com.apple.Keynote"
        tell dest
            set part to make new shape with properties {position:{x, y}, width:w, height:h}
            set rotation of part to r
            set opacity of part to alphaValue
        end tell
    end tell
end nativeShape
