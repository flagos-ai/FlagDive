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
            if (count of argv) > 3 then
                if item 4 of argv is "waves" then set baseTheme to first theme whose name is "动态波浪（深色）" or name is "Dynamic Waves (Dark)" or name is "Dynamic Waves Dark"
            end if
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
        set waveStyle to (name of document theme of workDoc) is in {"动态波浪（深色）", "Dynamic Waves (Dark)", "Dynamic Waves Dark"}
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
            if (count of argv) >= 9 then
                if item 9 of argv is "cover" then
                    if not waveStyle or item 5 of argv is not "title" then error "Only the cover title can change"
                    set beforeText to my coverText(dest)
                    if item 1 of beforeText is not item 6 of argv or item 2 of beforeText is not item 7 of argv then error "Cover changed"
                    set newTitle to item 8 of argv
                    repeat with i from 1 to 8
                        set targetBox to text item i of dest
                        if (object text of targetBox as text) is not "" then exit repeat
                    end repeat
                    set object text of targetBox to newTitle
                    my coverStyle(targetBox, 136, 202, true, {65535, 65535, 65535})
                    my accentInitials(targetBox, newTitle)
                    return {pageCount as text} & my coverText(dest)
                end if
            end if
            if (count of text items of dest) is not 4 or (not waveStyle and (count of shapes of dest) is 0) then error "Slide changed"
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
            if waveStyle and fieldName is "title" then
                set color of object text of targetBox to {65535, 65535, 65535}
                my accentInitials(targetBox, newValue)
            else
                set color of object text of targetBox to item 3 of oldStyle
            end if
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
            if (count of argv) >= 8 then
                if item 8 of argv is "cover" then
                    if not waveStyle then error "Unexpected cover theme"
                    my placeCover(dest, heading, detailText, layoutKind)
                    return {(count of slides of workDoc) as text} & my coverText(dest)
                end if
            end if
            my placeContent(dest, layoutKind, heading, detailText, waveStyle)
            return {(count of slides of workDoc) as text} & (object text of every text item of dest)
        end if
        if verb is "reopen" or verb is "reopenClose" then
            if modified of workDoc then error "Document changed after save"
            close workDoc
            set workDoc to open (POSIX file filePath)
            if (POSIX path of (file of workDoc as alias)) is not filePath then error "Opened different file"
            if (count of slides of workDoc) is not pageCount then error "Saved page count differs"
        end if
        if verb is "save" or verb is "observe" or verb is "reopen" or verb is "reopenClose" then
            if verb is "save" then save workDoc
            set contentsList to {}
            repeat with slideIndex from 1 to pageCount
                set dest to slide slideIndex of workDoc
                set isCover to false
                if (count of argv) >= 4 + slideIndex then set isCover to ((item (4 + slideIndex) of argv) is "cover")
                if isCover then
                    if not waveStyle then error "Unexpected cover theme"
                    set contentsList to contentsList & my coverText(dest)
                else
                    if (count of text items of dest) is not 4 then error "Slide changed"
                    if not waveStyle and (count of shapes of dest) is 0 then error "Missing page graphics"
                    repeat with val in (object text of every text item of dest)
                        if (val as text) is not "" then set end of contentsList to (val as text)
                    end repeat
                end if
            end repeat
            if verb is "reopenClose" then
                if not frontmost or (front document is not workDoc) or (modified of workDoc) then error "Reopened document changed"
                if (POSIX path of (file of workDoc as alias)) is not filePath then error "Document moved"
                close workDoc
            end if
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

-- The six boxes follow the model's field order. The wire delimiter is never
-- drawn on the slide. Rebuild the same body from the native objects on read.
on coverText(dest)
    set fieldsRead to {}
    tell application id "com.apple.Keynote"
        if (count of text items of dest) is not 8 or (count of shapes of dest) is not 3 then error "Cover structure changed"
        repeat with val in (object text of every text item of dest)
            if (val as text) is not "" then set end of fieldsRead to (val as text)
        end repeat
    end tell
    if (count of fieldsRead) is not 6 then error "Missing cover text"
    set combined to item 2 of fieldsRead
    repeat with i from 3 to 6
        set combined to combined & "|" & (item i of fieldsRead)
    end repeat
    return {item 1 of fieldsRead, combined}
end coverText

on coverStyle(boxRef, pointSize, maxHeight, heavy, ink)
    tell application id "com.apple.Keynote"
        set fontName to "PingFangSC-Regular"
        if heavy then set fontName to "PingFangSC-Semibold"
        set font of object text of boxRef to fontName
        set color of object text of boxRef to ink
        set size of object text of boxRef to pointSize
        repeat while (height of boxRef) > maxHeight and pointSize > 31
            set pointSize to pointSize - 4
            set size of object text of boxRef to pointSize
        end repeat
        if (height of boxRef) > maxHeight then error "Cover text does not fit"
    end tell
end coverStyle

on coverBox(dest, valueText, x, y, w, pointSize, maxHeight, heavy, ink)
    tell application id "com.apple.Keynote"
        tell dest
            set boxRef to make new text item with properties {object text:valueText}
            set position of boxRef to {x, y}
            set width of boxRef to w
        end tell
    end tell
    my coverStyle(boxRef, pointSize, maxHeight, heavy, ink)
    return boxRef
end coverBox

on placeCover(dest, heading, detailText, layoutKind)
    set savedDelimiter to AppleScript's text item delimiters
    set AppleScript's text item delimiters to "|"
    set fieldsIn to text items of detailText
    set AppleScript's text item delimiters to savedDelimiter
    if (count of fieldsIn) is not 5 then error "Incomplete cover"
    set whiteInk to {65535, 65535, 65535}
    set iceInk to {52900, 60300, 65535}
    set cyanInk to {21500, 59400, 64100}
    set headingY to 246
    if layoutKind is "聚焦" or layoutKind is "强调" then set headingY to 216
    set mainBox to my coverBox(dest, heading, 110, headingY, 1700, 136, 202, true, whiteInk)
    my accentInitials(mainBox, heading)
    my coverBox(dest, item 1 of fieldsIn, 117, 79, 1670, 46, 88, true, cyanInk)
    my coverBox(dest, item 2 of fieldsIn, 117, headingY + 236, 1660, 51, 180, false, iceInk)
    repeat with j from 0 to 2
        set x to 117 + 578 * j
        my nativeShape(dest, x + 6, 786, 484, 4, 0, 66)
        my coverBox(dest, item (3 + j) of fieldsIn, x, 843, 532, 58, 146, true, whiteInk)
    end repeat
end placeCover

-- Only editable, native Keynote objects. The model selects a composition
-- for each page. Text is passed through unmodified, including punctuation.
on placeContent(dest, layoutKind, heading, detailText, waveStyle)
    set xTitle to 122
    set yTitle to 252
    set wTitle to 1060
    set titleSize to 101
    set xDetail to 124
    set yDetail to 580
    set wDetail to 1020
    set detailSize to 55
    set titleInk to {4500, 8350, 13400}
    set detailInk to {14500, 19600, 24200}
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
    if waveStyle then
        set xTitle to 126
        set xDetail to 131
        set yTitle to 246
        set yDetail to 474
        set wTitle to 1690
        set wDetail to 1660
        set titleSize to 116
        set detailSize to 50
        set titleInk to {65535, 65535, 65535}
        set detailInk to {52300, 60700, 65535}
        if layoutKind is "聚焦" or layoutKind is "流程" then
            set yTitle to 152
            set yDetail to 365
            set titleSize to 103
        end if
        if layoutKind is "并列" then
            set wTitle to 799
            set wDetail to 815
            set xDetail to 981
            set yDetail to 269
            set titleSize to 92
        end if
    end if
    tell application id "com.apple.Keynote"
        tell dest
            set headingBox to make new text item with properties {object text:heading}
            set position of headingBox to {xTitle, yTitle}
            set width of headingBox to wTitle
            set font of object text of headingBox to "PingFangSC-Semibold"
            set color of object text of headingBox to titleInk
            set size of object text of headingBox to titleSize
            set detailBox to make new text item with properties {object text:detailText}
            set position of detailBox to {xDetail, yDetail}
            set width of detailBox to wDetail
            set font of object text of detailBox to "PingFangSC-Regular"
            set color of object text of detailBox to detailInk
            set size of object text of detailBox to detailSize
        end tell
        set maxTitle to yDetail - yTitle - 42
        if layoutKind is "并列" then set maxTitle to 620
        if layoutKind is "流程" then set maxTitle to 252
        repeat while (height of headingBox) > maxTitle and titleSize > 40
            set titleSize to titleSize - 5
            set size of object text of headingBox to titleSize
        end repeat
        if waveStyle and layoutKind is not "并列" then
            repeat while (height of detailBox) > (detailSize * 1.72) and detailSize > 43
                set detailSize to detailSize - 1
                set size of object text of detailBox to detailSize
            end repeat
            if (height of detailBox) > (detailSize * 1.72) then set width of detailBox to 1130
        end if
        repeat while (height of detailBox) > (982 - yDetail) and detailSize > 30
            set detailSize to detailSize - 3
            set size of object text of detailBox to detailSize
        end repeat
        if (height of headingBox) > maxTitle or (height of detailBox) > (982 - yDetail) then error "Text does not fit"
    end tell
    if waveStyle then return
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

on accentInitials(titleItem, titleValue)
    set pieces to words of titleValue
    repeat with piece in pieces
        set fragment to piece as text
        if (length of fragment) > 1 and (length of fragment) < 6 then
            set eligible to true
            considering case
                repeat with letter in characters of fragment
                    if "ABCDEFGHIJKLMNOPQRSTUVWXYZ" does not contain (letter as text) then set eligible to false
                end repeat
            end considering
            if eligible then
                set firstChar to offset of fragment in titleValue
                set lastChar to firstChar + (length of fragment) - 1
                tell application id "com.apple.Keynote"
                    set color of characters firstChar thru lastChar of object text of titleItem to {21500, 59400, 64100}
                end tell
            end if
        end if
    end repeat
end accentInitials

on nativeShape(dest, x, y, w, h, r, alphaValue)
    tell application id "com.apple.Keynote"
        tell dest
            set part to make new shape with properties {position:{x, y}, width:w, height:h}
            set rotation of part to r
            set opacity of part to alphaValue
        end tell
    end tell
end nativeShape
