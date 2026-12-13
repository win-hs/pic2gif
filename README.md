# pic2gif

把幾張照片做成 GIF 動畫，全部在瀏覽器裡完成，照片不會上傳。

- 拖進照片（JPG、PNG、WebP），依拍攝時間、再依檔名排序，可拖曳調整順序
- 每張停留 0.1–3 秒、播放方式（一直重複／播一次／來回）
- 裁切範圍（自由／16:9／1:1），套用到每一張
- 淡入淡出過場（0.1–1 秒）
- 寬度 480／720／1080／原尺寸；照片大小不一時留黑邊或裁切填滿
- 預覽就是 GIF 實際播放的樣子

純 HTML／JavaScript，不用建置。GIF 編碼用 [gifenc](https://github.com/mattdesl/gifenc)（MIT），從 jsDelivr 載入。

本機預覽：`python -m http.server 4380`，開 http://localhost:4380/
