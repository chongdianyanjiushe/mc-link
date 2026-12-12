using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Threading;

namespace MCLink.App.Services
{
    /// <summary>INotifyPropertyChanged 基类 + 简易命令实现（不引入 MVVM 框架）。</summary>
    public abstract class ObservableObject : INotifyPropertyChanged
    {
        public event PropertyChangedEventHandler? PropertyChanged;

        protected void Raise([CallerMemberName] string? name = null)
            => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));

        protected void Raise(params string[] names)
        {
            foreach (var n in names) PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(n));
        }

        protected bool Set<T>(ref T field, T value, [CallerMemberName] string? name = null)
        {
            if (EqualityComparer<T>.Default.Equals(field, value)) return false;
            field = value;
            Raise(name);
            return true;
        }
    }

    /// <summary>同步命令。</summary>
    public sealed class RelayCommand : ICommand
    {
        private readonly Action<object?> _execute;
        private readonly Func<object?, bool>? _canExecute;

        public RelayCommand(Action<object?> execute, Func<object?, bool>? canExecute = null)
        {
            _execute = execute;
            _canExecute = canExecute;
        }

        public RelayCommand(Action execute, Func<bool>? canExecute = null)
            : this(_ => execute(), canExecute == null ? null : _ => canExecute())
        {
        }

        public event EventHandler? CanExecuteChanged;

        public bool CanExecute(object? parameter) => _canExecute?.Invoke(parameter) ?? true;

        public void Execute(object? parameter) => _execute(parameter);

        public void RaiseCanExecuteChanged() => CanExecuteChanged?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>异步命令：执行期间自动禁用，避免重复点击。</summary>
    public sealed class AsyncCommand : ICommand
    {
        private readonly Func<object?, System.Threading.Tasks.Task> _execute;
        private readonly Func<object?, bool>? _canExecute;
        private bool _running;

        public AsyncCommand(Func<object?, System.Threading.Tasks.Task> execute, Func<object?, bool>? canExecute = null)
        {
            _execute = execute;
            _canExecute = canExecute;
        }

        public event EventHandler? CanExecuteChanged;

        public bool CanExecute(object? parameter) => !_running && (_canExecute?.Invoke(parameter) ?? true);

        public async void Execute(object? parameter)
        {
            if (_running) return;
            _running = true;
            RaiseCanExecuteChanged();
            try
            {
                await _execute(parameter);
            }
            catch (Exception e)
            {
                Toast.Error(e.Message);
            }
            finally
            {
                _running = false;
                RaiseCanExecuteChanged();
            }
        }

        public void RaiseCanExecuteChanged() => CanExecuteChanged?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>UI 线程调度 + 简单去抖（用于搜索框输入）。</summary>
    public static class Ui
    {
        public static Dispatcher Dispatcher => Application.Current.Dispatcher;

        public static void Post(Action action)
        {
            var d = Dispatcher;
            if (d.CheckAccess()) action();
            else d.BeginInvoke(action, DispatcherPriority.Normal);
        }

        public static System.Threading.Tasks.Task Delay(int ms)
            => System.Threading.Tasks.Task.Delay(ms);
    }

    /// <summary>输入去抖器。</summary>
    public sealed class Debouncer
    {
        private readonly DispatcherTimer _timer;
        private Action? _action;

        public Debouncer(int milliseconds)
        {
            _timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(milliseconds) };
            _timer.Tick += (_, _) =>
            {
                _timer.Stop();
                _action?.Invoke();
            };
        }

        public void Run(Action action)
        {
            _action = action;
            _timer.Stop();
            _timer.Start();
        }

        /// <summary>异步版本：到点后启动任务，未观察的异常交给全局处理。</summary>
        public void Run(Func<System.Threading.Tasks.Task> action)
        {
            Run(() => _ = Guarded(action));
        }

        private static async System.Threading.Tasks.Task Guarded(Func<System.Threading.Tasks.Task> action)
        {
            try
            {
                await action();
            }
            catch (Exception ex)
            {
                Toast.Error(ex.Message);
            }
        }
    }
}
