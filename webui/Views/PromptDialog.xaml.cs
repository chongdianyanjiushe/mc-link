using System.Threading.Tasks;
using System.Windows;
using System.Windows.Input;
using System.Windows.Media.Animation;

namespace MCLink.App.Views
{
    /// <summary>轻量提示 / 确认对话框（替代 MessageBox，保证深色风格一致）。</summary>
    public partial class PromptDialog : Window
    {
        private bool _isInput;

        private PromptDialog(string title, string message, bool input, string? initial)
        {
            InitializeComponent();
            _isInput = input;
            TitleText.Text = title;
            MessageText.Text = message;
            MessageText.Visibility = string.IsNullOrWhiteSpace(message) ? Visibility.Collapsed : Visibility.Visible;

            if (input)
            {
                InputBox.Visibility = Visibility.Visible;
                InputBox.Text = initial ?? "";
                Loaded += (_, _) =>
                {
                    InputBox.Focus();
                    InputBox.SelectAll();
                };
            }
            else
            {
                InputBox.Visibility = Visibility.Collapsed;
            }

            // 输入模式下回车确认
            PreviewKeyDown += (_, e) =>
            {
                if (e.Key == Key.Escape) { Value = null; Close(); }
                else if (e.Key == Key.Enter && input) { Value = InputBox.Text; Close(); }
            };

            Opacity = 0;
            BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, System.TimeSpan.FromMilliseconds(130)));
        }

        public string? Value { get; private set; }

        private static PromptDialog Create(Window? owner, string title, string message, bool input, string? initial)
        {
            var dlg = new PromptDialog(title, message, input, initial);
            if (owner != null && owner.IsVisible)
            {
                dlg.Owner = owner;
                dlg.WindowStartupLocation = WindowStartupLocation.CenterOwner;
            }
            return dlg;
        }

        /// <summary>输入框对话框，返回 null 表示取消。</summary>
        public static string? Ask(Window? owner, string title, string label, string? initial = "")
        {
            var dlg = Create(owner, title, label, true, initial);
            dlg.ShowDialog();
            return dlg.Value;
        }

        /// <summary>确认对话框。</summary>
        public static bool Confirm(Window? owner, string title, string message)
        {
            var dlg = Create(owner, title, message, false, null);
            dlg.ShowDialog();
            return dlg.Value == "ok";
        }

        private void OnOk(object sender, RoutedEventArgs e)
        {
            Value = _isInput ? (InputBox.Text ?? "") : "ok";
            Close();
        }

        private void OnCancel(object sender, RoutedEventArgs e)
        {
            Value = null;
            Close();
        }
    }
}
