/**
 * "Xem hướng dẫn" of the stock and finance pages (page-guide.tsx), keyed by the tab a page belongs to,
 * so a detail page (a receipt, a dish recipe) shows the guide of its list. Product copy says "bạn".
 */
export type PageGuide = {
  title: string;
  /** What the page is for, one or two sentences. */
  intro: string;
  /** Who can open it. */
  who: string;
  steps: { title: string; text: string }[];
  notes: string[];
  related?: { href: string; label: string }[];
};

const stockStaff = "Chủ quán, Quản lý và Bếp. Giá nhập, giá vốn và giá trị tồn chỉ chủ quán thấy.";
const ownerOnly = "Chỉ chủ quán.";

export const pageGuides: Record<string, PageGuide> = {
  "/dashboard/stock": {
    title: "Tổng quan kho",
    intro: "Xem nhanh tình trạng kho nguyên liệu: món nào sắp hết, lô nào sắp hết hạn, kho đang trị giá bao nhiêu và biến động gần đây.",
    who: stockStaff,
    steps: [
      { title: "Bắt đầu dùng kho", text: "Thêm nguyên liệu ở tab Nguyên liệu, rồi ghi số tồn hiện có bằng một phiếu Kiểm kê (tồn đầu kỳ). Từ đó, mỗi lần mua hàng thì lập phiếu Nhập kho." },
      { title: "Theo dõi hằng ngày", text: "Mục \"Cần nhập thêm\" liệt kê nguyên liệu dưới mức tối thiểu hoặc đã hết. Mục \"Hạn sử dụng\" liệt kê lô hết hạn trong 3 ngày tới." },
      { title: "Tự trừ kho theo đơn", text: "Khi đã có công thức món, chủ quán bật \"Tự trừ kho theo đơn\" để mỗi đơn hoàn tất tự trừ nguyên liệu." },
    ],
    notes: [
      "Tiền nhập kho không phải chi phí: nó nằm trong giá trị tồn và chỉ thành giá vốn khi món được bán, hoặc thành hao hụt khi xuất hủy.",
      "Phiếu nháp chưa tính vào tồn kho cho đến khi được xác nhận.",
    ],
    related: [{ href: "/dashboard/stock/ingredients", label: "Nguyên liệu" }, { href: "/dashboard/stock/counts", label: "Kiểm kê" }],
  },
  "/dashboard/stock/ingredients": {
    title: "Nguyên liệu",
    intro: "Danh sách nguyên liệu của quán, kèm tồn kho, mức tối thiểu và đơn vị tính.",
    who: stockStaff,
    steps: [
      { title: "Thêm nguyên liệu", text: "Bấm \"+ Thêm nguyên liệu\", nhập tên, nhóm, đơn vị cơ sở (g, ml, cái…) và đơn vị mua (ví dụ 1 kg = 1.000 g). Có thể thêm ảnh và giá mua tham khảo." },
      { title: "Thêm nhiều cùng lúc", text: "Dùng \"Nhập từ Excel\" với file .xlsx hoặc .csv. Bạn xem trước từng dòng rồi mới xác nhận." },
      { title: "Đặt mức tối thiểu", text: "Khi tồn xuống dưới mức này, nguyên liệu được đánh dấu \"Sắp hết\" trên Tổng quan kho." },
      { title: "Ngừng dùng", text: "Nguyên liệu không còn dùng thì bấm \"Ngừng dùng\" trong trang chi tiết. Lịch sử của nó vẫn được giữ." },
    ],
    notes: [
      "Nguyên liệu mới có tồn bằng 0. Ghi số đang có bằng phiếu Kiểm kê, hoặc tạo phiếu Nhập kho khi mua hàng.",
      "Tồn kho luôn tính theo đơn vị cơ sở; đơn vị mua chỉ để nhập phiếu cho tiện.",
    ],
  },
  "/dashboard/stock/receipts": {
    title: "Nhập kho",
    intro: "Ghi lại mỗi lần mua nguyên liệu về quán. Phiếu nhập cộng tồn kho và tính lại giá vốn bình quân.",
    who: stockStaff,
    steps: [
      { title: "Tạo phiếu", text: "Bấm \"+ Tạo phiếu nhập\", chọn nhà cung cấp, ngày nhập (và kho nhận, nếu quán có nhiều kho)." },
      { title: "Thêm dòng", text: "Mỗi dòng gồm nguyên liệu, số lượng, đơn vị, đơn giá và hạn sử dụng (nếu có). Phí vận chuyển của phiếu được chia vào giá nhập từng dòng theo thành tiền." },
      { title: "Lưu nháp hoặc xác nhận", text: "Lưu nháp nếu chưa nhận đủ hàng. Bấm \"Xác nhận nhập kho\" khi hàng đã về: tồn kho được cộng ngay." },
    ],
    notes: [
      "Giá vốn bình quân mới = (giá trị tồn trước + giá trị nhập) ÷ (số lượng tồn trước + số lượng nhập).",
      "Phiếu đã xác nhận không sửa hay xóa được. Nhập nhầm thì lập phiếu xuất hoặc phiếu kiểm kê để điều chỉnh.",
      "Tiền nhập kho không ghi vào Chi phí, để lợi nhuận không bị trừ hai lần.",
    ],
    related: [{ href: "/dashboard/stock/suppliers", label: "Nhà cung cấp" }],
  },
  "/dashboard/stock/issues": {
    title: "Xuất kho",
    intro: "Ghi lại nguyên liệu lấy ra khỏi kho mà không qua đơn bán: dùng nội bộ, hàng hỏng, hàng hủy.",
    who: stockStaff,
    steps: [
      { title: "Chọn loại xuất", text: "Nguyên liệu hỏng và Xuất hủy được tính là hao hụt. Dùng nội bộ và Phục vụ sản xuất là nguyên liệu đã dùng." },
      { title: "Thêm dòng", text: "Chọn nguyên liệu và số lượng. Cột \"Còn lại sau xuất\" cho biết tồn sau khi ghi phiếu." },
      { title: "Ghi phiếu", text: "Nhập lý do rồi bấm ghi. Tồn kho bị trừ ngay theo giá vốn bình quân lúc xuất." },
    ],
    notes: [
      "Kho không đủ hàng thì cả phiếu không được ghi.",
      "Phiếu xuất đã ghi không sửa được. Xuất nhầm thì lập phiếu kiểm kê để đưa tồn kho về đúng thực tế.",
      "Nguyên liệu dùng cho đơn bán được trừ tự động khi bật \"Tự trừ kho theo đơn\", không cần lập phiếu xuất.",
    ],
  },
  "/dashboard/stock/transfers": {
    title: "Điều chuyển kho",
    intro: "Mang nguyên liệu từ kho này sang kho khác, ví dụ từ kho chính ra quầy bếp.",
    who: stockStaff,
    steps: [
      { title: "Tạo phiếu", text: "Bấm \"+ Phiếu điều chuyển mới\", chọn kho chuyển đi và kho nhận." },
      { title: "Thêm dòng", text: "Chọn nguyên liệu và số lượng. Danh sách chỉ hiện nguyên liệu đang còn hàng ở kho chuyển đi." },
      { title: "Ghi phiếu", text: "Kho đi bị trừ, kho đến được cộng cùng lúc, theo giá vốn bình quân của kho đi." },
    ],
    notes: [
      "Cần ít nhất 2 kho. Chủ quán thêm kho ở tab \"Các kho\".",
      "Điều chuyển không làm đổi tổng tồn và giá trị tồn của quán.",
      "Hạn sử dụng gần nhất của các lô lấy đi được mang sang kho nhận.",
      "Phiếu đã ghi không sửa được. Chuyển nhầm thì lập phiếu điều chuyển ngược lại.",
    ],
    related: [{ href: "/dashboard/stock/warehouses", label: "Các kho" }],
  },
  "/dashboard/stock/counts": {
    title: "Kiểm kê",
    intro: "Đếm số nguyên liệu thực có trong kho và đưa tồn trên hệ thống về đúng số đếm.",
    who: stockStaff,
    steps: [
      { title: "Tạo phiếu", text: "Bấm \"+ Tạo phiếu kiểm kê\", chọn ngày (và kho, nếu có nhiều kho). Tồn trên hệ thống được ghi sẵn để so." },
      { title: "Đếm và nhập số", text: "Nhập số đếm được cho từng nguyên liệu. Bạn có thể lưu dần và đếm tiếp sau." },
      { title: "Xác nhận", text: "Bấm xác nhận khi đếm xong: phần chênh lệch thừa hoặc thiếu được ghi vào sổ kho." },
    ],
    notes: [
      "Dùng phiếu kiểm kê đầu tiên để ghi tồn đầu kỳ khi mới bắt đầu dùng kho.",
      "Phần chênh lệch được ghi vào Lịch sử kho với loại Kiểm kê, theo giá vốn bình quân lúc xác nhận.",
      "Nên kiểm kê định kỳ, ví dụ cuối tuần, để phát hiện sớm thất thoát.",
    ],
  },
  "/dashboard/stock/recipes": {
    title: "Công thức món",
    intro: "Khai báo mỗi phần món dùng bao nhiêu nguyên liệu, để tính giá vốn món và tự trừ kho khi bán.",
    who: "Chủ quán, Quản lý và Bếp sửa định lượng. Chỉ chủ quán thấy giá vốn và chuyển món sang tính giá vốn theo công thức.",
    steps: [
      { title: "Chọn món", text: "Mở một món trong danh sách và thêm từng nguyên liệu với số lượng cho một phần, kèm tỷ lệ hao hụt nếu có (ví dụ thịt bỏ mỡ 10%)." },
      { title: "Bán thành phẩm", text: "Nước dùng, nước sốt, thịt ướp… là bán thành phẩm: khai báo một mẻ cho ra bao nhiêu (ví dụ 1 nồi = 10 lít), rồi dùng nó trong công thức món như một nguyên liệu." },
      { title: "Giá vốn theo công thức", text: "Chủ quán bật \"Theo công thức\" cho món: giá vốn tự cập nhật mỗi khi công thức hoặc giá nhập nguyên liệu đổi." },
    ],
    notes: [
      "Mỗi lần lưu là một phiên bản mới, có ghi người sửa.",
      "Đơn đã bán giữ nguyên giá vốn lúc bán; đổi công thức không làm sai báo cáo cũ.",
      "Công thức tính cho món gốc; lựa chọn thêm (size, topping) chưa có công thức riêng.",
    ],
    related: [{ href: "/dashboard/finance/costs", label: "Giá vốn món" }],
  },
  "/dashboard/stock/sales": {
    title: "Bán hàng trừ kho",
    intro: "Xem các đơn đã tự trừ nguyên liệu và lượng nguyên liệu đã dùng theo đơn bán.",
    who: stockStaff,
    steps: [
      { title: "Bật tự trừ kho", text: "Chủ quán bật \"Tự trừ kho theo đơn\" trên Tổng quan kho. Chỉ đơn hoàn tất sau lúc bật mới bị trừ." },
      { title: "Xem đơn đã trừ", text: "Mỗi đơn hoàn tất trừ nguyên liệu theo công thức món; bán thành phẩm được quy về nguyên liệu gốc." },
      { title: "Xem nguyên liệu đã dùng", text: "Bấm \"Nguyên liệu đã dùng\" để xem tổng đã dùng trong kỳ, rồi so với số kiểm kê." },
    ],
    notes: [
      "Đơn đang làm (đã xác nhận đến đang giao) được tính là tồn giữ chỗ: tồn khả dụng = tồn thực − giữ chỗ.",
      "Đơn bị hủy không trừ kho. Nếu bếp đã nấu, hãy lập phiếu xuất hủy.",
      "Kho thiếu hàng vẫn cho đơn hoàn tất; tồn có thể âm và được cảnh báo đỏ cho đến lần nhập sau.",
      "Món chưa có công thức thì không bị trừ kho.",
      "Giá trị nguyên liệu đã trừ cho mỗi món chính là giá vốn của món đó trong báo cáo lợi nhuận.",
    ],
    related: [{ href: "/dashboard/stock/recipes", label: "Công thức món" }],
  },
  "/dashboard/stock/suppliers": {
    title: "Nhà cung cấp",
    intro: "Danh bạ nơi quán mua nguyên liệu, kèm lịch sử nhập hàng và giá mua từng lần.",
    who: stockStaff,
    steps: [
      { title: "Thêm nhà cung cấp", text: "Bấm \"+ Thêm nhà cung cấp\". Chỉ tên là bắt buộc; số điện thoại, địa chỉ, người liên hệ có thể bổ sung sau." },
      { title: "Chọn khi nhập kho", text: "Chọn nhà cung cấp trên phiếu nhập để theo dõi bạn mua gì, ở đâu, giá bao nhiêu." },
    ],
    notes: ["Trang chi tiết nhà cung cấp liệt kê nguyên liệu đã cung cấp và các phiếu nhập đã xác nhận, giúp so giá giữa các nơi.", "Nhà cung cấp không còn mua thì bấm \"Ngừng hợp tác\"; lịch sử vẫn được giữ."],
  },
  "/dashboard/stock/history": {
    title: "Lịch sử kho",
    intro: "Sổ kho: mọi lần nhập, xuất, điều chuyển, kiểm kê và trừ theo đơn bán, theo thứ tự thời gian.",
    who: stockStaff,
    steps: [
      { title: "Chọn khoảng thời gian", text: "Dùng các nút nhanh (hôm nay, 7 ngày…) hoặc chọn từ ngày đến ngày." },
      { title: "Lọc", text: "Lọc theo nguyên liệu, loại biến động và kho. Bấm mã chứng từ để mở phiếu gốc." },
    ],
    notes: [
      "Sổ kho không sửa được. Sai sót được điều chỉnh bằng chứng từ mới (phiếu xuất, kiểm kê, điều chuyển ngược).",
      "Cột \"Tồn kho đó sau\" là tồn của kho đó ngay sau dòng biến động.",
    ],
  },
  "/dashboard/stock/warehouses": {
    title: "Các kho",
    intro: "Quản lý các nơi cất nguyên liệu của quán, ví dụ kho chính và quầy bếp.",
    who: "Chủ quán thêm, đổi tên, ngừng dùng kho và chọn kho trừ khi bán. Quản lý và Bếp xem danh sách.",
    steps: [
      { title: "Thêm kho", text: "Bấm \"+ Thêm kho\" và đặt tên. Quán dùng được tối đa 5 kho cùng lúc." },
      { title: "Chọn kho trừ khi bán", text: "Bấm \"Trừ khi bán ở đây\" ở kho mà bếp lấy nguyên liệu để nấu. Đơn hoàn tất từ lúc đó trừ ở kho này." },
      { title: "Mang hàng giữa các kho", text: "Dùng phiếu Điều chuyển. Phiếu nhập, xuất và kiểm kê cũng có ô chọn kho." },
    ],
    notes: [
      "\"Kho chính\" là kho mặc định và luôn được giữ.",
      "Kho chỉ ngừng dùng được khi đã trống, không còn phiếu nháp và không phải kho trừ khi bán.",
      "Khi quán chỉ có một kho, các ô chọn kho được ẩn đi.",
    ],
    related: [{ href: "/dashboard/stock/transfers", label: "Điều chuyển kho" }],
  },
  "/dashboard/finance": {
    title: "Tổng quan tài chính",
    intro: "Doanh thu, giá vốn, chi phí và lợi nhuận của quán trong một khoảng thời gian, kèm biểu đồ theo ngày và cơ cấu chi phí.",
    who: ownerOnly,
    steps: [
      { title: "Chọn kỳ", text: "Dùng các nút nhanh (hôm nay, tháng này…) hoặc chọn từ ngày đến ngày." },
      { title: "Đọc các chỉ số", text: "Lợi nhuận gộp = doanh thu − giá vốn món. Lợi nhuận ròng ước tính = lợi nhuận gộp − chi phí vận hành." },
      { title: "Bổ sung số liệu", text: "Khai báo giá vốn món ở tab Giá vốn và ghi các khoản chi ở tab Chi phí để lợi nhuận sát thực tế." },
    ],
    notes: [
      "Chỉ tính đơn đã hoàn tất và đã thanh toán. Đơn hủy không tính; đơn hoàn tiền được trừ lại.",
      "Doanh thu đã trừ phần giảm giá do quán chịu.",
      "Đơn cập nhật trạng thái nhiều lần cũng chỉ được ghi nhận một lần.",
    ],
    related: [{ href: "/dashboard/finance/costs", label: "Giá vốn món" }, { href: "/dashboard/finance/expenses", label: "Chi phí" }],
  },
  "/dashboard/finance/expenses": {
    title: "Chi phí vận hành",
    intro: "Ghi các khoản chi của quán: lương, mặt bằng, điện nước, marketing… để tính lợi nhuận ròng.",
    who: ownerOnly,
    steps: [
      { title: "Thêm khoản chi", text: "Bấm \"+ Thêm khoản chi\", nhập tên, số tiền, danh mục và ngày phát sinh. Có thể đính kèm ảnh hóa đơn." },
      { title: "Tìm và lọc", text: "Tìm theo tên, lọc theo danh mục và khoảng thời gian; tổng chi của kỳ hiện ở đầu trang." },
      { title: "Sửa hoặc xóa", text: "Mở khoản chi để sửa hoặc xóa. Mọi thay đổi được ghi vào Lịch sử thay đổi của quán." },
    ],
    notes: [
      "Khoản chi được trừ vào lợi nhuận của ngày phát sinh.",
      "Nếu quán dùng Kho nguyên liệu, đừng ghi tiền mua nguyên liệu vào đây: giá trị đó đã thành giá vốn khi món được bán.",
    ],
  },
  "/dashboard/finance/costs": {
    title: "Giá vốn món",
    intro: "Chi phí nguyên liệu cho một phần của mỗi món, dùng để tính lợi nhuận gộp.",
    who: ownerOnly,
    steps: [
      { title: "Nhập trực tiếp", text: "Gõ giá vốn một phần vào cột giá vốn của từng món rồi bấm \"Lưu giá vốn\"." },
      { title: "Hoặc theo công thức", text: "Món có công thức trong Kho nguyên liệu có thể tính giá vốn tự động từ giá nhập nguyên liệu (hiện chữ \"Theo công thức\")." },
      { title: "Đơn cũ chưa có giá vốn", text: "Nếu có đơn đã bán khi món chưa có giá vốn, bấm \"Áp giá vốn cho đơn cũ\" để báo cáo các ngày đó được cập nhật." },
    ],
    notes: [
      "Lợi nhuận gộp một phần = giá bán thực tế − giá vốn.",
      "Mỗi đơn giữ giá vốn tại thời điểm bán: đổi giá vốn không làm sai báo cáo quá khứ.",
      "Khi bật \"Tự trừ kho theo đơn\", món có công thức lấy giá vốn bằng giá trị nguyên liệu đơn đó đã trừ kho, nên Tài chính và Kho luôn khớp. Giá vốn ở bảng này dùng cho món chưa có công thức.",
      "Lịch sử thay đổi giá vốn ghi lại 30 lần gần nhất.",
    ],
    related: [{ href: "/dashboard/stock/recipes", label: "Công thức món" }],
  },
  "/dashboard/finance/dishes": {
    title: "Lợi nhuận từng món",
    intro: "Mỗi món bán được bao nhiêu, lãi bao nhiêu, để biết món nào nên đẩy mạnh và món nào bán chạy nhưng lãi thấp.",
    who: ownerOnly,
    steps: [
      { title: "Chọn kỳ", text: "Dùng các nút nhanh hoặc chọn từ ngày đến ngày." },
      { title: "Sắp xếp", text: "Xếp theo lợi nhuận cao, thấp, bán chạy, biên lợi nhuận hoặc doanh thu." },
      { title: "Xuất file", text: "Bấm \"Xuất Excel\" để lưu bảng." },
    ],
    notes: [
      "Món đánh dấu * có phần bán khi chưa có giá vốn: lợi nhuận của món đó đang cao hơn thực tế.",
      "Doanh thu món đã trừ giảm giá quán chịu và hoàn tiền (chia theo giá trị từng món); không gồm phí giao.",
    ],
  },
  "/dashboard/finance/reports": {
    title: "Báo cáo tài chính",
    intro: "Kết quả kinh doanh của kỳ, từ doanh thu đến lợi nhuận ròng, so với kỳ trước; xuất Excel hoặc CSV để lưu hay gửi kế toán.",
    who: ownerOnly,
    steps: [
      { title: "Chọn kỳ và xuất file", text: "Chọn khoảng thời gian, bấm \"Xuất Excel đầy đủ\", hoặc xuất từng báo cáo (Excel hay CSV) ở mục Xuất báo cáo." },
      { title: "Hoàn tiền sau khi đơn hoàn tất", text: "Khi trả lại tiền cho khách (toàn bộ hoặc một phần) của đơn đã hoàn tất, bấm \"Ghi nhận hoàn tiền\" rồi nhập mã đơn, số tiền, lý do và ảnh biên lai. Doanh thu được trừ vào hôm nay." },
      { title: "Đối soát", text: "Bấm \"Đối soát kỳ này\" để kiểm tra sổ tài chính khớp với đơn hàng (tối đa 93 ngày mỗi lần)." },
    ],
    notes: [
      "Ghi hoàn tiền chỉ là ghi sổ, không chuyển tiền cho khách.",
      "Đơn bị hủy dùng chức năng hoàn tiền trong đơn hàng, không ghi ở đây.",
    ],
  },
};
