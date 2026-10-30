import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Check, CheckCheck, Trash2, Clock, User, Calendar, X } from 'lucide-react';
import { Button } from '../ui/button';
import { useAuth } from '../../context/AuthContext';
import { useWebSocket } from '../../contexts/WebSocketContext';
import { cn } from '../../lib/utils';
import { playTones } from '../../utils/audioContext';
import { SwipeableNotification } from './SwipeableNotification';

const API_URL = process.env.REACT_APP_BACKEND_URL;

export const NotificationBell = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const dropdownRef = useRef(null);
  const navigate = useNavigate();
  const { isFirefighter } = useAuth();
  const { addEventListener, isConnected } = useWebSocket();

  // Fetch notifications
  const fetchNotifications = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/api/user-notifications?limit=20`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setNotifications(data);
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
    }
  };

  // Fetch unread count
  const fetchUnreadCount = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/api/user-notifications/unread-count`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setUnreadCount(data.count);
      }
    } catch (error) {
      console.error('Error fetching unread count:', error);
    }
  };

  // Mark notification as read
  const markAsRead = async (notificationId) => {
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_URL}/api/user-notifications/${notificationId}/read`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(prev => 
        prev.map(n => n.id === notificationId ? { ...n, is_read: true } : n)
      );
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  // Mark all as read
  const markAllAsRead = async () => {
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_URL}/api/user-notifications/read-all`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  // Delete single notification
  const deleteNotification = async (notificationId) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/api/user-notifications/${notificationId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) return;
      setNotifications(prev => {
        const target = prev.find(n => n.id === notificationId);
        if (target && !target.is_read) setUnreadCount(c => Math.max(0, c - 1));
        return prev.filter(n => n.id !== notificationId);
      });
    } catch (error) {
      console.error('Error deleting notification:', error);
    }
  };

  // Clear all notifications
  const clearAll = async () => {
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_URL}/api/user-notifications/clear-all`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications([]);
      setUnreadCount(0);
      setConfirmClear(false);
    } catch (error) {
      console.error('Error clearing notifications:', error);
    }
  };

  // Handle notification click
  const handleNotificationClick = (notification) => {
    if (!notification.is_read) {
      markAsRead(notification.id);
    }
    
    // Determine where to navigate based on user role and notification type
    let targetPath = notification.link;
    
    // For firefighters, redirect to on-duty page for most notifications
    if (isFirefighter && notification.type !== 'overtime') {
      targetPath = '/on-duty';
    }
    
    if (targetPath) {
      navigate(targetPath);
      setIsOpen(false);
    }
  };

  // Get icon for notification type
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'overtime':
        return <Clock className="h-4 w-4 text-blue-500" />;
      case 'personnel_update':
        return <User className="h-4 w-4 text-purple-500" />;
      case 'assignment':
        return <Calendar className="h-4 w-4 text-green-500" />;
      default:
        return <Bell className="h-4 w-4 text-gray-500" />;
    }
  };

  // Format time ago
  const formatTimeAgo = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now - date) / 1000);
    
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
    return date.toLocaleDateString();
  };

  // Initial fetch and polling
  useEffect(() => {
    fetchNotifications();
    fetchUnreadCount();
    
    // Poll for new notifications every 30 seconds
    const interval = setInterval(() => {
      fetchUnreadCount();
      if (isOpen) {
        fetchNotifications();
      }
    }, 30000);
    
    return () => clearInterval(interval);
  }, [isOpen]);

  // Listen for WebSocket notification updates
  useEffect(() => {
    if (!isConnected) return;
    
    const handleNotificationUpdate = (data) => {
      if (data.type === 'user_notification' && data.event === 'new') {
        // Add new notification to the top of the list
        setNotifications(prev => [data.data, ...prev]);
        setUnreadCount(prev => prev + 1);
        
        // Play sound if enabled
        const settings = JSON.parse(localStorage.getItem('userSettings') || '{}');
        if (settings.soundEnabled) {
          playTones([[800, 0, 0.1], [600, 0.1, 0.15]], 0.25);
        }
      }
    };
    
    const cleanup = addEventListener('user_notification', handleNotificationUpdate);
    return cleanup;
  }, [isConnected, addEventListener]);

  // Refresh when dropdown opens
  useEffect(() => {
    if (isOpen) {
      fetchNotifications();
    } else {
      setConfirmClear(false);
    }
  }, [isOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <Button
        variant="ghost"
        size="icon"
        className="relative rounded-full"
        onClick={() => setIsOpen(!isOpen)}
        data-testid="notification-bell"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </Button>

      {/* Dropdown */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-card border border-border rounded-lg shadow-lg z-50 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/50">
            <h3 className="font-semibold text-sm">Notifications</h3>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={markAllAsRead}
                >
                  <CheckCheck className="h-3 w-3 mr-1" />
                  Mark all read
                </Button>
              )}
              {notifications.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => setConfirmClear(true)}
                  data-testid="notification-clear-all"
                >
                  <Trash2 className="h-3 w-3 mr-1" />
                  Clear all
                </Button>
              )}
            </div>
          </div>

          {confirmClear && (
            <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-red-500/10" data-testid="notification-clear-all-confirm">
              <span className="text-xs text-red-700 dark:text-red-300">Delete all {notifications.length} notifications?</span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setConfirmClear(false)} data-testid="notification-clear-all-cancel">
                  Cancel
                </Button>
                <Button size="sm" className="h-7 text-xs bg-red-600 hover:bg-red-700 text-white" onClick={clearAll} data-testid="notification-clear-all-confirm-button">
                  Delete all
                </Button>
              </div>
            </div>
          )}

          {/* Notification List */}
          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                <Bell className="h-8 w-8 mb-2 opacity-50" />
                <p className="text-sm">No notifications</p>
              </div>
            ) : (
              notifications.map((notification) => (
                <SwipeableNotification
                  key={notification.id}
                  id={notification.id}
                  onDelete={() => deleteNotification(notification.id)}
                  onClick={() => handleNotificationClick(notification)}
                  className="cursor-pointer"
                >
                  <div className={cn(
                    "group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50",
                    !notification.is_read && "bg-blue-500/5"
                  )}>
                    <div className="flex-shrink-0 mt-1">
                      {getNotificationIcon(notification.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn("text-sm", !notification.is_read && "font-semibold")}>
                          {notification.title}
                        </p>
                        {!notification.is_read && (
                          <div className="flex-shrink-0 h-2 w-2 rounded-full bg-blue-500 mt-1.5" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                        {notification.message}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs text-muted-foreground">
                          {formatTimeAgo(notification.created_at)}
                        </span>
                        {notification.link_label && (
                          <span className="text-xs text-blue-500 hover:underline">
                            {notification.link_label}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hidden sm:flex flex-shrink-0 h-7 w-7 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-600 transition-opacity"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); deleteNotification(notification.id); }}
                      aria-label="Delete notification"
                      data-testid={`notification-quick-delete-${notification.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </SwipeableNotification>
              ))
            )}
          </div>

          {/* Show All Notifications Footer */}
          <div 
            className="px-4 py-3 border-t border-border bg-muted/30 text-center cursor-pointer hover:bg-muted/50 transition-colors"
            onClick={() => {
              navigate('/notifications');
              setIsOpen(false);
            }}
            data-testid="show-all-notifications"
          >
            <span className="text-sm font-medium text-primary hover:underline">
              Show all notifications
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
